import datetime,json,time,sqlite3,sys
import audit,manual_push

def run(db,day,dry=False):
    batch='daily:'+day
    db.execute('create table if not exists daily_reports(day text primary key,aid integer,recipients integer)')
    if db.execute('select 1 from daily_reports where day=?',(day,)).fetchone():return
    rows=audit.run(db,day)
    aid=db.execute('select last_insert_rowid()').fetchone()[0]
    codes={r[1] for r in rows if r[0]=='超限'}-{'14','30'}
    db.commit()
    if not dry:
        target=datetime.datetime.combine(datetime.date.fromisoformat(day)+datetime.timedelta(days=1),datetime.time(8))
        time.sleep(max(0,target.timestamp()-time.time()))
        if time.time()-target.timestamp()>1800:raise RuntimeError('outside delivery window')
    db.execute('begin immediate')
    if db.execute('select version from audits where id=?',(aid,)).fetchone()[0]!=db.execute('select max(id) from price_history').fetchone()[0]:raise RuntimeError('pricing changed')
    db.execute('create table if not exists manual_jobs(batch text,aid integer,uid text,codes text,status text,created real,primary key(batch,uid))')
    people=manual_push.plan(db,aid,codes)[2] if codes else {}
    jobs=[(batch,aid,u,json.dumps(p['codes']),'排队中',time.time()) for u,p in people.items() if p['active']]
    db.execute('insert into daily_reports values(?,?,?)',(day,aid,len(jobs)))
    db.executemany('insert into manual_jobs values(?,?,?,?,?,?)',jobs)
    db.commit()
    print(day,'rows',len(rows),'stores over',len(codes),'recipients',len(jobs),'simulation',dry)

if __name__=='__main__':
    dry=sys.argv[1:]==['--test']
    db=sqlite3.connect('file:/var/lib/retail-price/organization.sqlite?mode='+('ro' if dry else 'rw'),uri=True,timeout=30)
    if dry:
        copy=sqlite3.connect(':memory:')
        db.backup(copy)
        db=copy
    run(db,str(datetime.date.today()-datetime.timedelta(days=1)),dry)
