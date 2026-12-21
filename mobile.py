import json,sqlite3,secrets,time,hashlib,hmac
from http.cookies import SimpleCookie

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def init(db):
    db.execute("""create table if not exists report_links(
        token text primary key,account text,aid integer,expiry real,codes text,
        requested real default 0,pending integer default 0,pin text,until real,tries integer)""")
    if 'shared' not in {r[1] for r in db.execute('pragma table_info(report_links)')}:
        db.execute('alter table report_links add column shared integer not null default 0')
    db.execute('create table if not exists report_sessions(token text primary key,account text,expiry real)')
    if db.execute("select 1 from sqlite_master where name='mobile_access'").fetchone():
        db.execute("""insert or ignore into report_links(token,account,aid,expiry,codes)
          select token,account,aid,expiry-900+2592000,codes from mobile_access where pin!='' and expiry>?""",(time.time()-2591100,))

def scope_for(db,uid,codes=None):
    scope=dict(db.execute('select code,scope from price_routes where account=? collate nocase',(uid,)))
    if codes:
        allowed=set(json.loads(codes))
        scope={k:v for k,v in scope.items() if k in allowed}
    return scope

def issue(db,uid,aid,codes=None):
    if not db.in_transaction:db.execute('begin immediate')
    init(db)
    scope=scope_for(db,uid)
    if not scope:raise ValueError('当前账号没有监控门店')
    shared='管理员' not in scope.values()
    key=secrets.token_urlsafe(24)
    db.execute('delete from report_links where expiry<=?',(time.time(),))
    db.execute('delete from report_sessions where expiry<=?',(time.time(),))
    db.execute('insert into report_links(token,account,aid,expiry,codes,shared) values(?,?,?,?,?,?)',
               (digest(key),uid,aid,time.time()+(604800 if shared else 2592000),json.dumps(list(scope) if codes is None else codes),shared))
    notice='链接 7 天有效，可直接转发。持有链接的人均可查看。' if shared else '管理员链接 30 天有效，使用后台账号登录。'
    return key,notice

def next_code(db):
    if not db.execute("select 1 from sqlite_master where name='report_links'").fetchone():return
    if not db.execute('select 1 from report_links where pending=1').fetchone():return
    db.execute('begin immediate')
    row=db.execute('select token,account,codes,requested,expiry from report_links where pending=1 order by requested limit 1').fetchone()
    if not row:
        db.commit()
        return
    token,uid,codes,requested,expiry=row
    now=time.time()
    db.execute('update report_links set pending=0 where token=?',(token,))
    if now-requested>60 or now>=expiry or not scope_for(db,uid,codes):
        db.commit()
        return
    pin=f'{secrets.randbelow(1000000):06}'
    db.execute('update report_links set pin=?,until=?,tries=5 where token=?',(digest(token+pin),now+300,token))
    return [None,uid,f'**商品价格预警 · 身份验证**\n验证码 **{pin}**，5 分钟内有效。请勿转发，非本人操作请忽略。']

def details(db,b,cookie='',admin_expiry=0):
    db.execute('begin immediate')
    init(db)
    now=time.time()
    sid=digest(cookie)
    if b.get('action')=='exit':
        db.execute('delete from report_sessions where token=?',(sid,))
        return dict(cookie='')
    token=digest(str(b.get('token','')))
    row=db.execute('select account,aid,codes,pin,until,tries,expiry,shared from report_links where token=? and expiry>?',(token,now)).fetchone()
    if not row:return
    uid,aid,codes,pin,until,tries,expiry,shared=row
    scope=scope_for(db,uid,codes)
    if not scope:return
    admin='管理员' in scope.values()
    if admin and admin_expiry<=now:return dict(adminLogin=True)
    direct=bool(shared) and not admin
    if (direct or admin) and b.get('action')=='request':return
    if b.get('action')=='request':
        last=db.execute('select max(requested) from report_links where account=? collate nocase',(uid,)).fetchone()[0]
        if now-last<60:return dict(wait=int(60-(now-last))+1)
        db.execute('update report_links set pending=1,requested=?,pin=null where token=?',(now,token))
        return dict(wait=60,queued=True)
    session=db.execute('select expiry from report_sessions where token=? and account=? collate nocase and expiry>?',(sid,uid,now)).fetchone()
    result=dict(shared=direct)
    if admin:
        result['admin']=True
        session=(admin_expiry,)
    elif direct:
        session=(expiry,)
    elif not session:
        if not b.get('pin'):return dict(login=True)
        if not pin or until<=now or tries<=0:return dict(error='验证码已失效，请重新获取。')
        if not hmac.compare_digest(pin,digest(token+str(b['pin']))):
            db.execute('update report_links set tries=tries-1 where token=?',(token,))
            return dict(error='验证码错误，请核对最新消息。')
        db.execute('update report_links set pin=null where token=?',(token,))
        result['cookie']=secrets.token_urlsafe(32)
        session=(now+86400,)
        db.execute('insert into report_sessions values(?,?,?)',(digest(result['cookie']),uid,session[0]))
    if aid==0:
        history=db.execute('select id,day,stamp from audits order by day desc,id desc').fetchall()
        result['history']=history
        aid=int(b.get('id') or (history[0][0] if history else 0))
    rec=db.execute('select day,data from audits where id=?',(aid,)).fetchone()
    if not rec:return
    day,data=rec
    rows=[x[:13] for x in json.loads(data) if x[0]=='超限' and x[1] in scope]
    return dict(result,role="、".join(sorted(set(scope.values()))),stores=len(scope),day=day,rows=rows,ttl=min(session[0],expiry)-now)

def handle(h,path,base,dbpath,admin_expiry=0):
    if h.path=='/mobile' and h.command=='GET':
        return h.reply((base/'mobile.html').read_bytes(),mime='text/html')
    if h.path=='/mobile.js' and h.command=='GET':
        return h.reply((base/'mobile.js').read_bytes(),mime='text/javascript')
    if h.command!='POST' or h.path!='/mobile/data' or h.headers.get('Origin')!=path:
        return h.reply({},403)
    try:
        n=int(h.headers.get('Content-Length','0'))
        if not 0<n<1024:return h.reply({},400)
        cookies=SimpleCookie(h.headers.get('Cookie',''))
        cookie=cookies['price_view'].value if 'price_view' in cookies else ''
        with sqlite3.connect(dbpath) as db:
            data=details(db,json.loads(h.rfile.read(n)),cookie,admin_expiry)
    except (ValueError,AttributeError,sqlite3.Error,TypeError):data=None
    if data and 'cookie' in data:
        value=data.pop('cookie')
        raw=json.dumps(data,ensure_ascii=False).encode()
        h.send_response(200)
        h.send_header('Set-Cookie',f'price_view={value}; Max-Age={86400 if value else 0}; Path=/mobile; Secure; HttpOnly; SameSite=Strict')
        h.send_header('Cache-Control','no-store')
        h.send_header('Content-Type','application/json; charset=utf-8')
        h.send_header('Content-Length',str(len(raw)))
        h.end_headers()
        return h.wfile.write(raw)
    h.reply(data or {},200 if data else 403)
