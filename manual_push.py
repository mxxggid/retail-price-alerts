import sqlite3,json,time,hashlib,sys,os
import mobile

def plan(db,aid,codes):
    day,data=db.execute('select day,data from audits where id=?',(aid,)).fetchone() or (None,'[]')
    rows=[r for r in json.loads(data) if r[0]=='超限' and r[1] in codes and r[1] not in ('14','30')]
    if not rows:raise ValueError('所选门店无超限记录')
    db.execute('create table if not exists price_bot_users(account text primary key,activated text)')
    stores={r[1] for r in rows}
    people={}
    for code,u,role,name,active in db.execute("""select r.code,r.account,r.scope,p.name,b.account from price_routes r join people p on p.account=r.account left join price_bot_users b on b.account=r.account collate nocase order by r.account,r.code"""):
        if code not in stores:continue
        item=people.setdefault(u,dict(name=name,roles=[],codes=[],active=bool(active)))
        if role not in item['roles']:item['roles'].append(role)
        item['codes'].append(code)
    for v in people.values():v['count']=sum(r[1] in v['codes'] for r in rows)
    return day,rows,people

def api(db,b):
    db.execute('begin immediate')
    db.execute('create table if not exists manual_jobs(batch text,aid integer,uid text,codes text,status text,created real,primary key(batch,uid))')
    if b['op']=='push.status':
        return dict(states=db.execute('select status,count(*) from manual_jobs where batch=? group by status',(b['batch'],)).fetchall())
    aid=int(b['id'])
    day,rows,people=plan(db,aid,set(b['codes']))
    batch=hashlib.sha256(json.dumps([aid,rows,people]).encode()).hexdigest()
    if b['op']=='push.preview':
        return dict(day=day,batch=batch,count=len(rows),people=list(people.values()))
    if b['op']!='push.send' or batch!=b.get('batch'):raise ValueError('范围已变化，请重新预览')
    if not os.environ.get('PRICE_HASH'):raise ValueError('请在服务器管理页面推送')
    if not db.execute('select 1 from manual_jobs where batch=?',(batch,)).fetchone():
        for uid,v in people.items():
            if v['active']:
                db.execute('insert into manual_jobs values(?,?,?,?,?,?)',(batch,aid,uid,json.dumps(v['codes']),'排队中',time.time()))
    return dict(batch=batch)

def take(db):
    if not db.execute("select 1 from sqlite_master where name='manual_jobs'").fetchone():return
    db.execute('begin immediate')
    job=db.execute("select rowid,aid,uid,codes,created from manual_jobs where status='排队中' order by rowid limit 1").fetchone()
    if not job:return
    i,aid,u,codes,t=job
    day,rows,p=plan(db,aid,set(json.loads(codes)))
    if time.time()-t>600 or u not in p or not p[u]['active'] or p[u]['codes']!=json.loads(codes):
        db.execute("update manual_jobs set status='已过期或权限变化' where rowid=?",(i,))
        return
    db.execute("update manual_jobs set status='等待回执' where rowid=?",(i,))
    key,notice=mobile.issue(db,u,aid,p[u]['codes'])
    content=f"**商品价格预警 · {day}**\n本次范围内 {len(p[u]['codes'])} 家门店 · {len(rows)} 条超限\n"
    for r in sorted(rows,key=lambda r:float(r[12])/float(r[7]),reverse=True)[:3]:
        content+=f"\n{r[2]}｜{r[5]}\n均价 {float(r[12]):.2f} 元/{r[6]}，限价 {r[9]}\n"
    return [i,u,content+f"\n[查看本次超限明细](https://price.example.com/mobile#{key})\n{notice}"]

if __name__=='__main__':
    db=sqlite3.connect('file:/var/lib/retail-price/organization.sqlite?mode=rw',uri=True)
    for line in sys.stdin:
        try:
            with db:
                i,status=json.loads(line)
                if i:db.execute('update manual_jobs set status=? where rowid=?',(status,i))
                job=mobile.next_code(db) or take(db)
            print(json.dumps(job),flush=True)
        except Exception as e:
            print(type(e).__name__,file=sys.stderr)
            print('null',flush=True)
