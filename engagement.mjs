const formTypes = ['recruitment','event','feedback','other'];
const audiences = ['public','members','volunteer','core','admin','lead'];

export function registerEngagementRoutes({route,run,one,all,transaction,body,field,choice,error,requireUser,team,queueNotice}) {
  const current = (id) => one('SELECT id,role FROM users WHERE id=?',id);
  const placement = (id) => one('SELECT domain_id,position FROM domain_members WHERE user_id=?',id);

  function requireAdmin(user) {
    requireUser(user);
    if (current(user.id)?.role!=='admin') error(403,'The Admin role is required.');
  }

  function audienceFor(input) {
    if (input.audience===undefined) return 'public';
    if (audiences.includes(input.audience)) return input.audience;
    const domainId = typeof input.audience==='string' && /^domain:\d+$/.test(input.audience)
      ? Number(input.audience.slice(7)) : null;
    if (domainId && one('SELECT id FROM domains WHERE id=?',domainId)) return 'domain:'+domainId;
    error(400,'Choose a valid audience.');
  }

  function seesAudience(user,audience) {
    if (audience==='public') return true;
    if (!user) return false;
    if (audience==='members' || audience===user.role) return true;
    if (audience==='lead') return placement(user.id)?.position==='lead';
    return audience==='domain:'+placement(user.id)?.domain_id;
  }

  function googleLink(value, kind) {
    let url;
    try { url = new URL(value); } catch { error(400,`Enter a valid Google ${kind} link.`); }
    const allowed = kind==='Meet'
      ? url.hostname==='meet.google.com' && /^(\/[a-z]{3}-[a-z]{4}-[a-z]{3}|\/lookup\/[a-z0-9-]+)\/?$/i.test(url.pathname)
      : (url.hostname==='docs.google.com' && /^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[a-z0-9_-]+\/viewform\/?$/i.test(url.pathname)) ||
        (url.hostname==='forms.gle' && /^\/[a-z0-9]+\/?$/i.test(url.pathname));
    if (!allowed || url.protocol!=='https:' || url.username || url.password || url.port) {
      error(400,`Enter a valid Google ${kind} link.`);
    }
    return url.href;
  }

  function timeField(input,name) {
    const value = field(input,name,20,35);
    const time = Date.parse(value);
    if (!Number.isFinite(time) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
      error(400,'Enter valid opening and closing dates and times.');
    }
    return new Date(time).toISOString();
  }

  function formFields(input) {
    const opens = timeField(input,'opens_at');
    const closes = timeField(input,'closes_at');
    if (closes<=opens) error(400,'The close time must be after the open time.');
    return [field(input,'title',2,200),choice(input,'type',formTypes),googleLink(field(input,'url',8,500),'Forms'),
      opens,closes,audienceFor(input)];
  }

  route('GET','/audiences',({user})=>{
    requireUser(user);
    if (!team(user)) error(403,'Only staff can publish to an audience.');
    return {domains:all('SELECT id,name FROM domains ORDER BY name')};
  });
  route('GET','/forms',({user})=>{
    const now = new Date().toISOString();
    const admin = user?.role==='admin';
    return {
      canManage:admin,
      forms:all('SELECT * FROM google_forms ORDER BY opens_at DESC,id DESC')
        .filter(form=>admin || seesAudience(user,form.audience))
        .map(form=>{
          const state = now<form.opens_at ? 'scheduled' : now>=form.closes_at ? 'closed' : 'open';
          return {...form,state,url:admin || state==='open' ? form.url : null};
        })
    };
  });
  route('POST','/forms',async ({user,req})=>{
    requireAdmin(user);
    const input = await body(req);
    return transaction(()=>{
      requireAdmin(user);
      const result = run('INSERT INTO google_forms(title,type,url,opens_at,closes_at,audience) VALUES(?,?,?,?,?,?)',...formFields(input));
      return {id:Number(result.lastInsertRowid)};
    });
  });
  route('PATCH','/forms/(\\d+)',async ({user,req,params})=>{
    requireAdmin(user);
    const input = await body(req);
    const id = Number(params[0]);
    return transaction(()=>{
      requireAdmin(user);
      if (!run('UPDATE google_forms SET title=?,type=?,url=?,opens_at=?,closes_at=?,audience=? WHERE id=?',...formFields(input),id).changes) {
        error(404,'Form not found.');
      }
      return {id};
    });
  });
  route('GET','/recruitment',({user})=>{
    const now = new Date().toISOString();
    const form = all(`SELECT id,title,opens_at,closes_at,audience FROM google_forms WHERE type='recruitment'
      AND closes_at>? ORDER BY CASE WHEN opens_at<=? THEN 0 ELSE 1 END,CASE WHEN opens_at<=? THEN closes_at ELSE opens_at END,id`,now,now,now)
      .find(item=>seesAudience(user,item.audience));
    if (!form) return {recruitment:null};
    return {recruitment:{id:form.id,title:form.title,opens_at:form.opens_at,closes_at:form.closes_at}};
  });

  route('GET','/notices',({user})=>all('SELECT * FROM notices ORDER BY id DESC').filter(notice=>seesAudience(user,notice.audience)));
  route('POST','/notices',async ({user,req})=>{
    requireUser(user);
    if (!team(user)) error(403,'Only staff can publish a notice.');
    const input = await body(req);
    const title = field(input,'title');
    const content = field(input,'body',1,5000);
    const meet = field(input,'meet_url',0,500);
    return transaction(()=>{
      if (!team(current(user.id))) error(403,'Only staff can publish a notice.');
      const audience = audienceFor(input);
      const id = Number(run('INSERT INTO notices(title,body,audience,meet_url) VALUES(?,?,?,?)',
        title,content,audience,meet ? googleLink(meet,'Meet') : null).lastInsertRowid);
      for (const recipient of all('SELECT u.id,u.role,u.email FROM subscribers s JOIN users u ON s.email=u.email')) {
        if (seesAudience(recipient,audience)) queueNotice(recipient.email,id,
          audience==='public' ? 'KAEWS Chronicle: '+title : 'KAEWS Chronicle: New notice',
          audience==='public' ? content : 'Sign in to KAEWS Chronicle to read the notice.');
      }
      return {id};
    });
  });
}
