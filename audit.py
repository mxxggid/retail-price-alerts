import json,os,tomllib,urllib.request,urllib.parse,datetime,pathlib
from decimal import Decimal as N

def rpc(method,params,sid={}):
    cfg=tomllib.loads((pathlib.Path.home()/'.codex/config.toml').read_text(encoding='utf-8-sig'))['mcp_servers']['lemon-agi']
    url=cfg['url']
    assert urllib.parse.urlsplit(url).netloc=='cloud.nhsoft.cn' and url.startswith('https://')
    h={'Authorization':'Bearer '+os.environ[cfg['bearer_token_env_var']],'Content-Type':'application/json','Accept':'application/json, text/event-stream',**sid}
    body=dict(jsonrpc='2.0',method=method,params=params)
    if not method.startswith('notifications'):body['id']=1
    with urllib.request.urlopen(urllib.request.Request(url,json.dumps(body).encode(),h),timeout=90) as r:
        if r.headers.get('Mcp-Session-Id'):sid['Mcp-Session-Id']=r.headers['Mcp-Session-Id']
        if 'id' not in body:return
        if 'event-stream' in r.headers.get('Content-Type',''):
            for line in r:
                if line.startswith(b'data:'):
                    v=json.loads(line[5:])
                    if 'id' in v:return v['result']
        return json.load(r)['result']
if __name__=='__main__':
    print(rpc('initialize',dict(protocolVersion='2025-03-26',capabilities={},clientInfo=dict(name='price-center',version='1')))['protocolVersion'])
    rpc('notifications/initialized',{})
    print([t['name'] for t in rpc('tools/list',{})['tools']])
def fetch(day,codes):
    sid={}
    rpc('initialize',dict(protocolVersion='2025-03-26',capabilities={},clientInfo=dict(name='price-center',version='1')),sid)
    rpc('notifications/initialized',{},sid)
    def call(ability,body):
        v=rpc('tools/call',dict(name='call_agi_ability',arguments=dict(ability=ability,method='POST',body=body)),sid)
        r=v.get('structuredContent') or json.loads(v['content'][0]['text'])
        if r.get('code')!=0:raise ValueError('乐檬查询未成功，请检查数据权限')
        return r['result']
    mapping={}
    for i in range(1,101):
        rows=call('nhsoft.ama.ai.branch.find',dict(page_number=i,page_size=100))
        for r in rows:
            c=str(r['branch_code'])
            if c in codes:
                if c in mapping:raise ValueError('门店代码重复 '+c)
                mapping[c]=r['branch_num']
        if len(rows)<100 or len(mapping)==len(codes):break
    if codes-mapping.keys():raise ValueError('未匹配门店 '+','.join(codes-mapping.keys()))
    result={}
    for i in range(0,len(mapping),50):
        nums=list(mapping.values())[i:i+50]
        data=call('nhsoft.report.ai.itemsales.find',dict(branch_nums=nums,summary_types=['branch','item'],bizday_start=day,bizday_end=day))
        if len(data['rows'])!=data['total_count']:raise ValueError('销售结果不完整')
        for r in data['rows']:
            c=str(r['branch_code'])
            key=c,str(r['item_code'])
            if mapping.get(c)!=r['branch_num'] or r['branch_num'] not in nums or key in result:raise ValueError('乐檬返回门店或商品代码冲突')
            result[key]=r
    return result

def compare(p,r):
    if not r:return '无记录',None
    if r.get('item_price') is None or (r.get('total_num') or 0)<=0:return '销量待核实',None
    weights={'斤':500,'市斤':500,'公斤':1000,'千克':1000,'kg':1000,'克':1,'g':1}
    a,b=str(r['unit'] or '').strip().lower(),p['unit'].lower()
    v=N(str(r['item_price']))
    if p.get('code')=='264041' and a=='桶' and b=='提': a=b
    if a!=b:
        if a not in weights or b not in weights:return '单位待核实',None
        v=v*weights[b]/weights[a]
    return ('超限' if v>N(p['cap']) else '正常'),str(v)

def run(db,day):
    datetime.date.fromisoformat(day)
    version=db.execute('select max(id) from price_history').fetchone()[0]
    products=json.loads(db.execute('select data from price_history where id=?',(version,)).fetchone()[0])
    if not products or not all(p['reviewed'] for p in products.values()):raise ValueError('请先完成全部商品复核')
    stores=db.execute("select code,name,area from stores where code not in ('14','30')").fetchall()
    sales=fetch(day,{c for c,_,_ in stores})
    rows=[]
    for c,name,area in stores:
        for k,p in products.items():
            r=sales.get((c,k))
            status,v=compare(p,r)
            rows.append([status,c,name,area,k,p['name'],p['unit'],p['price'],p['rate'],p['cap'],r['unit'] if r else '',r['item_price'] if r else '',v])
    if db.execute('select max(id) from price_history').fetchone()[0]!=version:raise ValueError('价格已变动，请重新排查')
    db.execute("create table if not exists audits(id integer primary key,day text,version integer,stamp text,data text)")
    db.execute("insert into audits(day,version,stamp,data) values(?,?,datetime('now','localtime'),?)",(day,version,json.dumps(rows,ensure_ascii=False)))
    return rows

import threading
lock=threading.Lock()
def api(db,b):
    db.execute("create table if not exists audits(id integer primary key,day text,version integer,stamp text,data text)")
    if b['op']=='audit.run':
        if not lock.acquire(False):raise ValueError('已有排查正在运行')
        try:
            run(db,b['day'])
            db.commit()
        except (KeyError,OSError,AssertionError,json.JSONDecodeError) as e:
            raise ValueError('乐檬连接失败，请核对网络及本机 MCP 配置。未写入结果') from e
        finally: lock.release()
    history=db.execute('select id,day,version,stamp from audits order by id desc').fetchall()
    rows=[]
    if history:
        rows=json.loads(db.execute('select data from audits where id=?',(b.get('id') or history[0][0],)).fetchone()[0])
    return dict(history=history,rows=rows,yesterday=str(datetime.date.today()-datetime.timedelta(days=1)),title=db.execute('select title from price_history order by id desc limit 1').fetchone()[0])
