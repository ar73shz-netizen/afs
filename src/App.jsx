import React, { useEffect, useMemo, useState } from 'react';
import api from './api';

const tabs = [
  ['home','داشبورد','⌂'], ['chat','گفتگو','◌'], ['tasks','لیست کار','☷'],
  ['mine','کارهای من','✓'], ['archive','بایگانی','▣']
];
const statusLabel = {new:'ثبت‌شده',todo:'شروع‌نشده',doing:'در حال انجام',blocked:'متوقف‌شده',review:'منتظر تأیید',done:'تکمیل‌شده'};
const priorityColor = n => n <= 2 ? 'blue' : n <= 4 ? 'green' : n <= 6 ? 'yellow' : n <= 8 ? 'pink' : 'red';

export default function App() {
  const [user,setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('rasa_user')); } catch { return null; } });
  const [tab,setTab] = useState('home');
  const [tasks,setTasks] = useState([]);
  const [categories,setCategories] = useState([]);
  const [messages,setMessages] = useState([]);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [refresh,setRefresh] = useState(0);

  async function load() {
    if (!user) return;
    try {
      const [t,c,m] = await Promise.all([
        api.get('/tasks'), api.get('/categories'), api.get('/messages/general')
      ]);
      setTasks(t.data); setCategories(c.data); setMessages(m.data);
      setError('');
    } catch (e) { setError(e.response?.data?.message || 'ارتباط با سرور برقرار نشد. تنظیمات سرور را بررسی کنید.'); }
  }
  useEffect(() => { load(); }, [user,refresh]);
  const active = tasks.filter(t => !t.archived_at);
  const mine = active.filter(t => t.assignees?.some(a => a.id === user?.id));
  const archived = tasks.filter(t => !!t.archived_at);

  async function logout() {
    localStorage.removeItem('rasa_token'); localStorage.removeItem('rasa_user'); setUser(null);
  }
  if (!user) return <Login onLogin={u => setUser(u)} />;
  return <div className="app-shell">
    <header className="topbar">
      <div><div className="brand">رسا <span>ارتباط</span></div><small>سامانه هماهنگی همکاران</small></div>
      <button className="avatar" onClick={logout} title="خروج">{(user.display_name || user.username).slice(0,1)}</button>
    </header>
    {error && <div className="notice error">{error}</div>}
    <main>
      {tab === 'home' && <Dashboard user={user} tasks={active} mine={mine} setTab={setTab} />}
      {tab === 'tasks' && <TaskList tasks={active} categories={categories} user={user} reload={()=>setRefresh(x=>x+1)} />}
      {tab === 'mine' && <TaskList tasks={mine} categories={categories} user={user} reload={()=>setRefresh(x=>x+1)} mine />}
      {tab === 'archive' && <TaskList tasks={archived} categories={categories} user={user} reload={()=>setRefresh(x=>x+1)} archive />}
      {tab === 'chat' && <Chat messages={messages} reload={()=>setRefresh(x=>x+1)} />}
    </main>
    <nav className="bottom-nav">{tabs.map(([id,label,ico])=><button key={id} className={tab===id?'selected':''} onClick={()=>setTab(id)}><b>{ico}</b><span>{label}</span></button>)}</nav>
  </div>;
}

function Login({onLogin}) {
  const [username,setUsername]=useState(''); const [password,setPassword]=useState('');
  const [err,setErr]=useState(''); const [loading,setLoading]=useState(false);
  async function submit(e) {
    e.preventDefault(); setLoading(true); setErr('');
    try {
      const {data}=await api.post('/auth/login',{username,password});
      localStorage.setItem('rasa_token',data.token); localStorage.setItem('rasa_user',JSON.stringify(data.user)); onLogin(data.user);
    } catch(e) { setErr(e.response?.data?.message || 'ورود ناموفق بود.'); }
    finally { setLoading(false); }
  }
  return <div className="login-wrap"><form className="login-card" onSubmit={submit}>
    <div className="logo-mark">ر</div><h1>رسا ارتباط</h1><p>ورود به فضای کاری همکاران</p>
    <label>نام کاربری<input value={username} onChange={e=>setUsername(e.target.value)} autoComplete="username" required /></label>
    <label>رمز عبور<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required /></label>
    {err && <div className="notice error">{err}</div>}
    <button className="primary full" disabled={loading}>{loading?'در حال ورود...':'ورود به برنامه'}</button>
  </form></div>;
}

function Dashboard({user,tasks,mine,setTab}) {
  const overdue=tasks.filter(t=>t.due_at && new Date(t.due_at)<new Date() && !['done','review'].includes(t.status)).length;
  const waiting=tasks.filter(t=>t.status==='review').length;
  return <section>
    <div className="welcome"><div><h2>سلام، {user.display_name || user.username} 👋</h2><p>امروز چه کاری را جلو می‌بریم؟</p></div><span className="welcome-icon">✦</span></div>
    <div className="stat-grid">
      <Stat label="کارهای فعال" value={tasks.length} tone="purple"/>
      <Stat label="کارهای من" value={mine.length} tone="blue"/>
      <Stat label="عقب‌افتاده" value={overdue} tone="pink"/>
      <Stat label="منتظر تأیید" value={waiting} tone="yellow"/>
    </div>
    <div className="section-head"><h3>آخرین کارها</h3><button className="text-btn" onClick={()=>setTab('tasks')}>مشاهده همه</button></div>
    {tasks.slice(0,5).map(t=><TaskCard key={t.id} task={t} compact />)}
    {!tasks.length && <Empty text="هنوز کاری ثبت نشده است."/>}
  </section>;
}
function Stat({label,value,tone}) { return <div className={`stat ${tone}`}><span>{label}</span><strong>{value}</strong></div>; }
function Empty({text}) { return <div className="empty">{text}</div>; }

function TaskList({tasks,categories,user,reload,mine=false,archive=false}) {
  const [selected,setSelected]=useState(null); const [filter,setFilter]=useState('all');
  const filtered=tasks.filter(t=>filter==='all'||String(t.category_id)===filter);
  return <section>
    <div className="page-title"><div><h2>{mine?'کارهای من':archive?'بایگانی':'لیست کار'}</h2><p>{mine?'وظایف ارجاع‌شده به شما':archive?'سوابق کارهای بایگانی‌شده':'پیگیری امور بخش‌های مختلف'}</p></div></div>
    <div className="chips"><button className={filter==='all'?'active':''} onClick={()=>setFilter('all')}>همه</button>{categories.map(c=><button key={c.id} className={filter===String(c.id)?'active':''} onClick={()=>setFilter(String(c.id))}>{c.name}</button>)}</div>
    {filtered.map(t=><TaskCard key={t.id} task={t} onClick={()=>setSelected(t)} />)}
    {!filtered.length && <Empty text="موردی برای نمایش وجود ندارد."/>}
    {selected && <TaskDetail task={selected} user={user} close={()=>setSelected(null)} reload={reload} mine={mine} />}
  </section>;
}
function TaskCard({task,onClick,compact=false}) {
  const p=priorityColor(task.priority || 1);
  const due=task.due_at?new Date(task.due_at):null;
  const days=due?Math.ceil((due-new Date())/86400000):null;
  return <button className="task-card" onClick={onClick || (()=>{})}>
    <span className={`priority-dot ${p}`}></span><div className="task-main"><strong>{task.title}</strong><small>{task.category_name || 'بدون دسته'} · {statusLabel[task.status]||task.status}</small>
    {!compact && <div className="progress"><i style={{width:`${task.progress||0}%`}}/></div>}</div>
    <div className="task-side">{due && <small className={days<0?'late':''}>{days<0?`${Math.abs(days)} روز تأخیر`:days===0?'امروز':`${days} روز`}</small>}<b>{task.progress||0}%</b></div>
  </button>;
}
function TaskDetail({task,user,close,reload,mine}) {
  const [progress,setProgress]=useState(task.progress||0); const [report,setReport]=useState('');
  const [loading,setLoading]=useState(false); const [err,setErr]=useState('');
  async function sendReport(finish=false) {
    setLoading(true); setErr('');
    try {
      await api.post(`/tasks/${task.id}/reports`,{body:report,progress,status:finish?'review':undefined});
      close(); reload();
    } catch(e) { setErr(e.response?.data?.message||'ثبت گزارش انجام نشد.'); }
    finally { setLoading(false); }
  }
  return <div className="modal-backdrop" onClick={close}><div className="modal" onClick={e=>e.stopPropagation()}>
    <button className="close" onClick={close}>×</button><h2>{task.title}</h2><p>{task.description||'بدون شرح'}</p>
    <div className="detail-meta"><span>اهمیت {task.priority}/۱۰</span><span>{statusLabel[task.status]}</span><span>{task.category_name}</span></div>
    <h3>پیشرفت: {task.progress||0}%</h3><div className="progress large"><i style={{width:`${task.progress||0}%`}}/></div>
    {mine && !task.archived_at && <><label>درصد پیشرفت<input type="range" min="0" max="100" value={progress} onChange={e=>setProgress(Number(e.target.value))}/></label><label>گزارش اقدامات<textarea value={report} onChange={e=>setReport(e.target.value)} placeholder="اقداماتی که انجام داده‌اید را بنویسید..."/></label>
      {err&&<div className="notice error">{err}</div>}<button className="primary full" disabled={loading||!report.trim()} onClick={()=>sendReport(false)}>ثبت گزارش پیشرفت</button><button className="success-btn full" disabled={loading} onClick={()=>sendReport(true)}>درخواست تأیید پایان کار</button></>}
  </div></div>;
}
function Chat({messages,reload}) {
  const [body,setBody]=useState(''); const [sending,setSending]=useState(false); const [err,setErr]=useState('');
  async function send(e){e.preventDefault();if(!body.trim())return;setSending(true);try{await api.post('/messages/general',{body});setBody('');reload();}catch(e){setErr(e.response?.data?.message||'ارسال پیام انجام نشد.');}finally{setSending(false);}}
  return <section><div className="page-title"><div><h2>گفتگوی عمومی</h2><p>فضای هماهنگی همه همکاران</p></div></div>
    <div className="chat-list">{messages.map(m=><div className="message" key={m.id}><b>{m.display_name||m.username}</b><p>{m.body}</p><small>{new Date(m.created_at).toLocaleString('fa-IR')}</small></div>)}</div>
    {err&&<div className="notice error">{err}</div>}
    <form className="chat-compose" onSubmit={send}><input value={body} onChange={e=>setBody(e.target.value)} placeholder="پیام خود را بنویسید..."/><button className="primary" disabled={sending}>ارسال</button></form>
  </section>;
}