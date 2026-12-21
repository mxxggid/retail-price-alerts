import mobile,json,sqlite3,sys,datetime
def activate(db,uid,cmd='明细'):
    if not uid:return
    db.execute("create table if not exists price_bot_users(account text primary key,activated text)")
    db.execute("""insert into price_bot_users select ?,datetime('now','localtime')
                  where not exists(select 1 from price_bot_users where account=? collate nocase)""",(uid,uid))
    db.commit()
    scope=mobile.scope_for(db,uid)
    if not scope:return '机器人已激活。当前账号没有可查看的监控门店，请联系运营部核对账号和门店绑定。'
    if cmd not in ('激活','明细','昨日明细','历史明细'):
        return '机器人已激活。发送「明细」「昨日明细」或「历史明细」查看价格超限记录。'
    sql='select day,data,id from audits'
    args=()
    if cmd=='昨日明细':
        zone=datetime.timezone(datetime.timedelta(hours=8))
        day=datetime.datetime.now(zone).date()-datetime.timedelta(days=1)
        sql+=' where day=?'
        args=(str(day),)
    row=db.execute(sql+' order by day desc,id desc limit 1',args).fetchone()
    if not row:return '昨日暂无排查记录。' if args else '暂无排查记录。'
    if cmd=='历史明细':
        key,notice=mobile.issue(db,uid,0)
        return f'[选择历史排查记录](https://price.example.com/mobile#{key})\n{notice}'
    text='**商品价格预警 · 激活成功**' if cmd=='激活' else '**商品价格预警**'
    text+='\n身份：'+'、'.join(sorted(set(scope.values())))+f' · 可查看 {len(scope)} 家门店'
    rows=[r for r in json.loads(row[1]) if r[0]=='超限' and r[1] in scope and r[1] not in ('14','30')]
    text+=f'\n\n**{row[0]} 价格超限摘要**\n{len(rows)} 条超限 · {len(set(r[1] for r in rows))} 家门店 · {len(set(r[4] for r in rows))} 个商品'
    for i,r in enumerate(sorted(rows,key=lambda x:float(x[12])/float(x[7]),reverse=True)[:3],1):
        text+=f'\n\n{i}. {r[2]}｜{r[5]}\n限价 {r[9]}，销售均价 {float(r[12]):.2f} 元/{r[6]}，较总部价上涨 {(float(r[12])/float(r[7])-1)*100:.2f}%'
    key,notice=mobile.issue(db,uid,row[2],list(scope))
    return text+f'\n\n[查看手机明细（{len(rows)}条）](https://price.example.com/mobile#{key})\n{notice}'
if __name__=='__main__':
    with sqlite3.connect('file:/var/lib/retail-price/organization.sqlite?mode=rw',uri=True) as db:
        print(activate(db,sys.stdin.read().strip(),sys.argv[1]) or '')
