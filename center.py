"""Local-only directory. The two workbooks are read, never modified."""
import pricing, audit
from contextlib import closing
import base64, copy, io, json, re, secrets, sqlite3, sys, threading, webbrowser, zipfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent
DB = ROOT / 'organization.sqlite'
DESKTOP = ROOT / 'inputs'
FILES = {'stores':'门店表.xlsx','people':'运营管理部通讯录.xlsx'}
COLUMNS = {'stores':['门店代码','最新门店名称','区域名称'],
           'people':['账号','姓名','职务','部门']}
ROLES = ['店长','实习店长','加盟商']
PORT = 18736
HOST = f'127.0.0.1:{PORT}'
URL = 'http://' + HOST
TOKEN = secrets.token_hex(24)

def check(ok, message):
    if not ok:
        raise ValueError(message)

def read_table(kind, data):
    with zipfile.ZipFile(data) as z:
        check(sum(i.file_size for i in z.infolist()) < 40000000,'文件解压后过大')
    wb = load_workbook(data,read_only=True,data_only=True,keep_links=False)
    try:
        rows = wb.worksheets[0].iter_rows()
        headers = [str(c.value).strip() for c in next(rows,[])]
        cols = COLUMNS[kind]
        check(all(headers.count(h)==1 for h in cols),'首行需要唯一表头：'+'、'.join(cols))
        result, seen = {}, set()
        for n,row in enumerate(rows,2):
            cells = [row[headers.index(h)] for h in cols]
            values = [str(c.value if c.value is not None else '').strip() for c in cells]
            if not any(values): continue
            check(all(values[:2]) and not any(c.data_type=='e' for c in cells),f'第 {n} 行缺少代码、账号或名称，或单元格错误')
            key,name,a = values[:3]
            if isinstance(cells[0].value,(float,int)):
                check(float(cells[0].value).is_integer() and len(key)<=15,f'第 {n} 行代码请使用文本')
                key = str(int(cells[0].value))
                if re.fullmatch('0+',cells[0].number_format):
                    key=key.zfill(len(cells[0].number_format))
            check(key.casefold() not in seen,f'第 {n} 行重复的{cols[0]}：{key}')
            seen.add(key.casefold())
            result[key]=dict(name=name,**(dict(area=a) if kind=='stores' else dict(role=a,dept=values[3])))
        check(result,'空表无法导入')
        return result
    finally:
        wb.close()

def match(state):
    names={}
    for code,s in state['stores'].items():
        names.setdefault(s['name'],[]).append(code)
    links={code:[] for code in state['stores']}
    for uid,p in state['people'].items():
        if p['role'] not in ROLES or uid in state['off']: continue
        for path in re.split('[;；]',p['dept']):
            codes=names.get(path.strip().split('/')[-1].strip(),[])
            if len(codes)==1 and uid not in links[codes[0]]:
                links[codes[0]].append(uid)
    return links

def view(state):
    auto=match(state)
    stores={}
    for code,s in state['stores'].items():
        m=state['manual'].get(code,{})
        stores[code]={**s,'auto':auto[code],'manual':'staff' in m,
            'staff':m.get('staff',auto[code]),'managers':m.get('managers',[])}
    return {**state,'stores':stores}

def local_person(d,record,old=''):
    people=d['people']
    name=record['name'].strip()
    account=record.get('account','').strip()
    role=record['role']
    check(0<len(name)<=80 and not re.search(r'[\r\n\t]',name),'请填写姓名，最多 80 字')
    check(role in [*ROLES,'督导','运营管理'],'请选择有效职务')
    check(not account or re.fullmatch(r'[A-Za-z0-9_@.\-+]{1,64}',account),'账号请使用字母、数字或 _ @ . - +，最多 64 位')
    check(not account or account.casefold() not in {'__proto__','constructor','prototype'},'请检查账号')
    if old:
        check(people.get(old,{}).get('local') and people[old]['role']==role,'只能修改手动录入的姓名和账号')
    uid=account or (old if old and people[old].get('pending') else 'local:'+secrets.token_hex(10))
    check(all(u==old or u.casefold()!=uid.casefold() for u in people),'账号已存在，请直接选择通讯录中的人员')
    if old and old!=uid:
        del people[old]
        def replace(ids): return [uid if x==old else x for x in ids]
        for rel in d['manual'].values():
            if 'managers' in rel: rel['managers']=replace(rel['managers'])
            if 'staff' in rel: rel['staff']=replace(rel['staff'])
        if old in d['leaders']:
            if old.startswith('local:'):
                d['leaders']=replace(d['leaders'])
            else:
                d['leaders'].remove(old)
        d['off']=replace(d['off'])
    people[uid]=dict(name=name,role=role,dept='',local=True,pending=not account)
    return uid

def update(state,body):
    d=copy.deepcopy(state)
    op=body['op']
    people=d['people']
    if op=='store':
        code=body['code']
        s=d['stores'][code]
        check(isinstance(body.get('managers'),list),'页面已更新，请刷新后再操作')
        managers=list(body['managers'])
        staff=list(body['staff'])
        auto=body['auto']
        if body.get('newStaff'):
            check(not body.get('batch'),'请在单店中添加门店人员')
            if auto: staff=match(d)[code]
            staff.append(local_person(d,body['newStaff']))
            auto=False
        if body.get('newManager'):
            check(body['newManager']['role']=='督导','请检查职务')
            managers.append(local_person(d,body['newManager']))
        check(len(set(managers))==len(managers) and all(u in people and u not in d['off'] for u in managers),'督导账号重复或无效')
        check(len(set(staff))==len(staff) and all(u in people and (people[u]['role'] in ROLES or '督导' in people[u]['role'])
            and u not in d['off'] for u in staff),'请检查门店人员')
        if body.get('batch'):
            check(s['area'],'批量设置需要区域')
            keep=set(body.get('keep',[]))
            for c,t in d['stores'].items():
                if t['area']==s['area']:
                    rel=d['manual'].setdefault(c,{})
                    rel['managers']=managers+[u for u in rel.get('managers',[]) if u in keep and u not in managers]
            return d
        m=d['manual'].setdefault(code,{})
        m['managers']=managers
        if auto: m.pop('staff',None)
        else: m['staff']=staff
    elif op=='person':
        local_person(d,body['person'],body.get('uid',''))
    elif op=='leaders':
        ids=body['ids']
        if body.get('newAdmin'):
            ids=[*ids,local_person(d,{**body['newAdmin'],'role':'运营管理'})]
        check(len(set(ids))==len(ids) and all(u in people and u not in d['off'] for u in ids),'请选择已启用的人员，不能重复')
        d['leaders']=ids
    elif op=='status':
        uid=body['uid']
        check(uid in people,'账号不存在')
        if uid in d['off']: d['off'].remove(uid)
        else:
            d['off'].append(uid)
            d['leaders']=[i for i in d['leaders'] if i!=uid]
            for m in d['manual'].values():
                if uid in m.get('managers',[]): m['managers'].remove(uid)
                if uid in m.get('staff',[]): m['staff'].remove(uid)
    else: raise ValueError('操作无效')
    return d

def merge(state,files):
    d=copy.deepcopy(state)
    check(files,'请选择文件')
    for kind,raw in files.items():
        check(kind in FILES,'文件类型不正确')
        d[kind]=read_table(kind,io.BytesIO(base64.b64decode(raw,validate=True)))
    if 'people' in files:
        incoming={u.casefold():u for u in d['people']}
        for u,p in state['people'].items():
            if not p.get('local'): continue
            if u.casefold() in incoming:
                key=incoming[u.casefold()]
                item=d['people'][key]
                check((item['name'],item['role'])==(p['name'],p['role']),
                      '账号 '+u+' 与手动人员姓名或岗位不同，请先核实')
                if key!=u: d['people'][u]=d['people'].pop(key)
            else: d['people'][u]=p
    changes={}
    for k in FILES:
        a,b=state[k],d[k]
        changes[k]=[sign+' '+i+' · '+row['name'] for sign,items in [
          ('新增',[(i,b[i]) for i in b if i not in a]),
          ('移除',[(i,a[i]) for i in a if i not in b]),
          ('变更',[(i,b[i]) for i in b if i in a and b[i]!=a[i]])] for i,row in items]
    # Invalidate manual assignments affected by source changes, never infer transfers.
    same={u for u,p in d['people'].items() if state['people'].get(u)==p or state['people'].get(u,{}).get('local')}
    d['off']=[u for u in d['off'] if u in d['people']]
    d['leaders']=[u for u in d['leaders'] if u in same]
    new=match(d)
    reset=[]
    for c,m in list(d['manual'].items()):
        if c not in new or d['stores'][c]!=state['stores'][c]:
            del d['manual'][c]
            if m.get('managers') or 'staff' in m: reset.append(c+' 门店关系')
            continue
        if not set(m.get('managers',[]))<=same:
            m['managers']=[u for u in m['managers'] if u in same]
            reset.append(c+' 督导')
        if 'staff' in m and not set(m['staff'])<=same:
            m['staff']=[u for u in m['staff'] if u in same]
            reset.append(c+' 移除已变动的门店人员，请重新核对')
    changes['reset']=reset+['全量权限移除 '+u for u in state['leaders'] if u not in same]
    return d,changes

def connect():
    db=sqlite3.connect(DB)
    db.execute('CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, stamp TEXT, action TEXT, data TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS stores(code TEXT PRIMARY KEY,name TEXT,area TEXT)')
    if any(col[1]=='owner' for col in db.execute('PRAGMA table_info(stores)')):
        db.execute('ALTER TABLE stores DROP COLUMN owner')
    db.execute('CREATE TABLE IF NOT EXISTS people(account TEXT PRIMARY KEY,name TEXT,role TEXT,department TEXT,active INTEGER)')
    db.execute('CREATE TABLE IF NOT EXISTS assignments(code TEXT,account TEXT,role TEXT,source TEXT,PRIMARY KEY(code,account,role))')
    db.execute('CREATE TABLE IF NOT EXISTS price_leaders(account TEXT PRIMARY KEY)')
    db.execute("""CREATE VIEW IF NOT EXISTS price_routes AS
        WITH recipients(code,account,priority) AS (
            SELECT s.code,l.account,1 FROM stores s CROSS JOIN price_leaders l
            UNION ALL
            SELECT code,account,CASE role WHEN '督导' THEN 2 ELSE 3 END FROM assignments
        )
        SELECT r.code,r.account,CASE min(r.priority) WHEN 1 THEN '管理员' WHEN 2 THEN '督导' ELSE '门店人员' END AS scope
        FROM recipients r JOIN people p ON p.account=r.account JOIN stores s ON s.code=r.code
        WHERE p.active=1 AND p.account NOT LIKE 'local:%' AND r.code NOT IN ('14','30')
        GROUP BY r.code,r.account""")
    return db

def price_batches(db,alerts):
    """Only route price violations from audit rows or CSV records. No network or delivery side effects."""
    by_store={}
    for code,uid,role in db.execute('SELECT code,account,scope FROM price_routes'):
        by_store.setdefault(code,[]).append((uid,role))
    batches={}
    for row in alerts:
        if isinstance(row,dict):
            status,code=row.get('结果'),row.get('门店代码')
        else:
            status,code=row[:2]
        if status!='超限': continue
        for uid,role in by_store.get(str(code),[]):
            batches.setdefault(uid,[]).append((role,row))
    return batches

def save(db,d,action):
    db.execute("INSERT INTO history(stamp,action,data) VALUES(datetime('now','localtime'),?,?)",(action,json.dumps(d,ensure_ascii=False)))
    db.execute('DELETE FROM history WHERE id <= (SELECT max(id)-30 FROM history)')
    for t in ['stores','people','assignments','price_leaders']: db.execute('DELETE FROM '+t)
    for u,p in d['people'].items():
        db.execute('INSERT INTO people VALUES(?,?,?,?,?)',(u,p['name'],p['role'],p['dept'],u not in d['off']))
    for c,s in view(d)['stores'].items():
        db.execute('INSERT INTO stores VALUES(?,?,?)',(c,s['name'],s['area']))
        for u in s['managers']:
            db.execute('INSERT INTO assignments VALUES(?,?,?,?)',(c,u,'督导','人工'))
        for u in s['staff']:
            role=d['people'][u]['role']
            # Store membership and supervision may be held by the same person.
            db.execute('INSERT INTO assignments VALUES(?,?,?,?)',(c,u,'门店人员' if '督导' in role else role,'人工' if s['manual'] else '部门匹配'))
    db.executemany('INSERT INTO price_leaders VALUES(?)',[(u,) for u in d['leaders']])

def api(db,body):
    if str(body.get("op","")).startswith("price."): return pricing.api(db,body)
    history=db.execute('SELECT id,stamp,action FROM history ORDER BY id DESC').fetchall()
    rev=history[0][0]
    def get(i):
        row=db.execute('SELECT data FROM history WHERE id=?',(i,)).fetchone()
        check(row,'该版本不存在')
        d=json.loads(row[0])
        for s in d['stores'].values(): s.pop('owner',None)
        for rel in d['manual'].values():
            legacy=rel.pop('manager','')
            if legacy and 'managers' not in rel: rel['managers']=[legacy]
        return d
    state=get(rev)
    op=body.get('op')
    if op=='read':
        routes={c:[] for c in state['stores'] if c not in ('14','30')}
        for c,u,r in db.execute('SELECT code,account,scope FROM price_routes'):
            routes[c].append([u,r])
        return {**view(state),'rev':rev,'history':history,'routes':routes}
    check(body['rev']==rev,'数据已变更，请刷新后重试')
    if op=='restore':
        d=get(body['id'])
        label='恢复版本 '+str(body['id'])
    elif op in ('preview','import'):
        d,changes=merge(state,body['files'])
        if op=='preview': return changes
        label='更新表格'
    else:
        d=update(state,body)
        label={'store':'调整门店 '+body.get('code','')+(' 等同组门店' if body.get('batch') else ''),
               'person':'维护手动人员','leaders':'设置价格预警管理员','status':'调整账号状态'}[op]
    save(db,d,label)
    return api(db,dict(op='read'))

DB_LOCK = threading.Lock()

class HTTPServer(ThreadingHTTPServer):
    request_queue_size = 32

class Handler(BaseHTTPRequestHandler):
    timeout = 15

    def log_message(self, fmt, *args):
        # The launcher console may be closed or paused.
        pass

    def reply(self,data,code=200,mime='application/json'):
        if not isinstance(data,bytes): data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime+'; charset=utf-8')
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.headers.get('Host')!=HOST: return self.reply({},403)
        if self.path=='/health': return self.reply('org-center-v1')
        if self.path not in ['/','/app.js','/style.css','/prices.js','/prices.css','/audit.js']: return self.reply({},404)
        if self.path=='/': return self.reply((ROOT/'index.html').read_bytes().replace(b'__TOKEN__',TOKEN.encode()),mime='text/html')
        self.reply((ROOT/self.path[1:]).read_bytes(),mime='text/javascript' if self.path.endswith('js') else 'text/css')
    def do_POST(self):
        if self.path!='/api' or self.headers.get('Host')!=HOST or self.headers.get('Origin')!=URL or self.headers.get('X-Local')!=TOKEN:
            return self.reply({'error':'请刷新页面后再试'},403)
        try:
            size=int(self.headers.get('Content-Length','0'))
            check(0<size<12000000,'文件总大小请控制在 8 MB 以内')
            body=json.loads(self.rfile.read(size))
            if body.get('op','').startswith('push.'):
                import manual_push
                with closing(sqlite3.connect(DB)) as db, db:
                    result=manual_push.api(db,body)
            elif body.get('op') in ('audit.read','audit.run'):
                with closing(sqlite3.connect(DB)) as db, db:
                    result=audit.api(db,body)
                    batches=price_batches(db,result['rows'])
                    result['recipients']=len(batches)
            else:
                with DB_LOCK, closing(connect()) as db, db: result=api(db,body)
            self.reply(result)
        except ValueError as e: self.reply({'error':str(e)},400)
        except Exception as e:
            print(type(e).__name__)
            self.reply({'error':'无法处理请求，请检查 Excel 文件和表头。原数据未更改。'},400)

if __name__=='__main__':
    with connect() as db:
        if not db.execute('SELECT 1 FROM history').fetchone():
            save(db,dict(**{k:read_table(k,DESKTOP/f) for k,f in FILES.items()},manual={},leaders=[],off=[]),'首次导入')
        print('Stores / people / assignments:',*[db.execute('SELECT count(*) FROM '+t).fetchone()[0] for t in ('stores','people','assignments')])
    db.close()
    if '--init' in sys.argv: sys.exit()
    try: server=HTTPServer(('127.0.0.1',PORT),Handler)
    except OSError:
        if json.load(urlopen(URL+'/health',timeout=2))=='org-center-v1':
            webbrowser.open(URL)
            sys.exit()
        raise
    print(URL,'  Close this window to stop.')
    if '--no-open' not in sys.argv: webbrowser.open(URL)
    server.serve_forever()
