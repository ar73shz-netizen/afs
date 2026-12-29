import express from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { pool } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';
dotenv.config();
if(!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
const app=express(); const server=http.createServer(app);
app.use(cors({origin:process.env.CORS_ORIGIN==='*'?true:process.env.CORS_ORIGIN}));
app.use(express.json({limit:'10mb'}));
const io=new Server(server,{cors:{origin:process.env.CORS_ORIGIN==='*'?true:process.env.CORS_ORIGIN}});
const run=async(sql,params=[])=>{const [rows]=await pool.execute(sql,params);return rows;};
const taskAccess=async(userId,taskId)=> {
 const rows=await run(`SELECT t.id,t.category_id FROM tasks t LEFT JOIN task_assignees a ON a.task_id=t.id WHERE t.id=? AND (a.user_id=? OR EXISTS(SELECT 1 FROM user_category_permissions p WHERE p.user_id=? AND p.category_id=t.category_id AND p.can_view=1))`,[taskId,userId,userId]);
 return rows[0];
};
io.use((socket,next)=>{try{socket.user=jwt.verify(socket.handshake.auth?.token,process.env.JWT_SECRET);next();}catch{next(new Error('unauthorized'));}});
io.on('connection',socket=>{socket.join('general');socket.on('disconnect',()=>{});});
app.get('/health',(req,res)=>res.json({ok:true,service:'rasa-ertebat'}));
app.post('/api/auth/login',async(req,res)=>{
 try {const {username,password}=req.body;const rows=await run('SELECT id,username,display_name,password_hash,role,is_active FROM users WHERE username=?',[username]);
  const u=rows[0];if(!u||!u.is_active||!await bcrypt.compare(password,u.password_hash))return res.status(401).json({message:'نام کاربری یا رمز عبور اشتباه است.'});
  await run('UPDATE users SET last_login=NOW() WHERE id=?',[u.id]);
  const token=jwt.sign({id:u.id,username:u.username,role:u.role},process.env.JWT_SECRET,{expiresIn:'7d'});
  res.json({token,user:{id:u.id,username:u.username,display_name:u.display_name,role:u.role}});
 }catch(e){console.error(e);res.status(500).json({message:'خطای سرور در ورود.'});}
});
app.get('/api/me',requireAuth,(req,res)=>res.json(req.user));
app.get('/api/categories',requireAuth,async(req,res)=>{
 const rows=await run(`SELECT c.id,c.name FROM categories c LEFT JOIN user_category_permissions p ON p.category_id=c.id AND p.user_id=? WHERE ? IN ('owner','admin') OR p.can_view=1 ORDER BY c.sort_order,c.name`,[req.user.id,req.user.role]);
 res.json(rows);
});
app.post('/api/categories',requireAuth,requireAdmin,async(req,res)=>{
 const {name}=req.body;if(!name?.trim())return res.status(400).json({message:'نام قسمت الزامی است.'});
 const r=await run('INSERT INTO categories(name) VALUES(?)',[name.trim()]);res.status(201).json({id:r.insertId,name:name.trim()});
});
app.delete('/api/categories/:id',requireAuth,requireAdmin,async(req,res)=>{
 const count=await run('SELECT COUNT(*) n FROM tasks WHERE category_id=? AND archived_at IS NULL',[req.params.id]);
 if(count[0].n)return res.status(409).json({message:'ابتدا کارهای فعال این قسمت را منتقل یا تعیین تکلیف کنید.'});
 await run('DELETE FROM categories WHERE id=?',[req.params.id]);res.json({ok:true});
});
app.get('/api/tasks',requireAuth,async(req,res)=>{
 const admin=['owner','admin'].includes(req.user.role);
 const rows=await run(`SELECT t.*,c.name category_name FROM tasks t JOIN categories c ON c.id=t.category_id
 WHERE (?=1 OR EXISTS(SELECT 1 FROM task_assignees a WHERE a.task_id=t.id AND a.user_id=?) OR EXISTS(SELECT 1 FROM user_category_permissions p WHERE p.user_id=? AND p.category_id=t.category_id AND p.can_view=1))
 ORDER BY t.archived_at IS NULL DESC,t.due_at IS NULL,t.due_at`,[admin?1:0,req.user.id,req.user.id]);
 for(const t of rows){t.assignees=await run('SELECT u.id,u.username,u.display_name FROM task_assignees a JOIN users u ON u.id=a.user_id WHERE a.task_id=?',[t.id]);}
 res.json(rows);
});
app.post('/api/tasks',requireAuth,requireAdmin,async(req,res)=>{
 const {category_id,title,description,due_at,starts_at,priority=1,assignee_ids=[]}=req.body;
 if(!category_id||!title?.trim())return res.status(400).json({message:'قسم و عنوان کار الزامی است.'});
 const r=await run('INSERT INTO tasks(category_id,title,description,starts_at,due_at,priority,created_by) VALUES(?,?,?,?,?,?,?)',[category_id,title.trim(),description||'',starts_at||null,due_at||null,Math.max(1,Math.min(10,Number(priority))),req.user.id]);
 for(const id of [...new Set(assignee_ids)])await run('INSERT IGNORE INTO task_assignees(task_id,user_id) VALUES(?,?)',[r.insertId,id]);
 io.emit('tasks:changed',{id:r.insertId});res.status(201).json({id:r.insertId});
});
app.put('/api/tasks/:id',requireAuth,requireAdmin,async(req,res)=>{
 const {category_id,title,description,starts_at,due_at,priority,status,assignee_ids}=req.body;
 await run('UPDATE tasks SET category_id=COALESCE(?,category_id),title=COALESCE(?,title),description=COALESCE(?,description),starts_at=?,due_at=?,priority=COALESCE(?,priority),status=COALESCE(?,status),updated_at=NOW() WHERE id=?',[category_id,title,description,starts_at||null,due_at||null,priority,status,req.params.id]);
 if(Array.isArray(assignee_ids)){await run('DELETE FROM task_assignees WHERE task_id=?',[req.params.id]);for(const id of [...new Set(assignee_ids)])await run('INSERT IGNORE INTO task_assignees(task_id,user_id) VALUES(?,?)',[req.params.id,id]);}
 io.emit('tasks:changed',{id:Number(req.params.id)});res.json({ok:true});
});
app.delete('/api/tasks/:id',requireAuth,requireAdmin,async(req,res)=>{await run('DELETE FROM tasks WHERE id=?',[req.params.id]);io.emit('tasks:changed',{id:Number(req.params.id)});res.json({ok:true});});
app.post('/api/tasks/:id/reports',requireAuth,async(req,res)=>{
 const allowed=await taskAccess(req.user.id,req.params.id);
 const admin=['owner','admin'].includes(req.user.role);
 if(!allowed&&!admin)return res.status(403).json({message:'به این کار دسترسی ندارید.'});
 const {body,progress,status}=req.body;
 await run('INSERT INTO task_reports(task_id,user_id,body,progress) VALUES(?,?,?,?)',[req.params.id,req.user.id,body||'',progress??null]);
 if(progress!==undefined)await run('UPDATE tasks SET progress=?,updated_at=NOW() WHERE id=?',[Math.max(0,Math.min(100,Number(progress))),req.params.id]);
 if(status==='review')await run('UPDATE tasks SET status="review",updated_at=NOW() WHERE id=?',[req.params.id]);
 io.emit('tasks:changed',{id:Number(req.params.id)});res.status(201).json({ok:true});
});
app.get('/api/tasks/:id/reports',requireAuth,async(req,res)=>{
 const allowed=await taskAccess(req.user.id,req.params.id);if(!allowed&&!['owner','admin'].includes(req.user.role))return res.sendStatus(403);
 res.json(await run('SELECT r.*,u.display_name FROM task_reports r JOIN users u ON u.id=r.user_id WHERE task_id=? ORDER BY r.created_at',[req.params.id]));
});
app.post('/api/tasks/:id/archive',requireAuth,requireAdmin,async(req,res)=>{
 await run('UPDATE tasks SET status="done",archived_at=NOW(),approved_by=?,updated_at=NOW() WHERE id=?',[req.user.id,req.params.id]);io.emit('tasks:changed',{id:Number(req.params.id)});res.json({ok:true});
});
app.get('/api/messages/general',requireAuth,async(req,res)=>{
 res.json(await run('SELECT m.id,m.body,m.created_at,u.username,u.display_name FROM messages m JOIN users u ON u.id=m.user_id WHERE m.room_type="general" ORDER BY m.id DESC LIMIT 100').then(x=>x.reverse()));
});
app.post('/api/messages/general',requireAuth,async(req,res)=>{
 const body=req.body.body?.trim();if(!body)return res.status(400).json({message:'متن پیام خالی است.'});
 const r=await run('INSERT INTO messages(user_id,room_type,body) VALUES(?,"general",?)',[req.user.id,body]);
 const msg={id:r.insertId,body,username:req.user.username,created_at:new Date().toISOString()};io.to('general').emit('message:new',msg);res.status(201).json(msg);
});
app.get('/api/admin/users',requireAuth,requireAdmin,async(req,res)=>res.json(await run('SELECT id,username,display_name,role,is_active,last_login FROM users ORDER BY id')));
app.post('/api/admin/users',requireAuth,requireAdmin,async(req,res)=>{
 const {username,display_name,password,role='staff'}=req.body;
 if(!username||!password||!display_name)return res.status(400).json({message:'نام نمایشی، نام کاربری و رمز لازم است.'});
 if(!['staff','admin'].includes(role))return res.status(400).json({message:'نقش نامعتبر است.'});
 const hash=await bcrypt.hash(password,12);
 try{const r=await run('INSERT INTO users(username,display_name,password_hash,role) VALUES(?,?,?,?)',[username,display_name,hash,role]);res.status(201).json({id:r.insertId});}
 catch{res.status(409).json({message:'این نام کاربری قبلاً ثبت شده است.'});}
});
app.patch('/api/admin/users/:id',requireAuth,requireAdmin,async(req,res)=>{
 const {display_name,role,is_active,password}=req.body;
 if(password){await run('UPDATE users SET password_hash=? WHERE id=?',[await bcrypt.hash(password,12),req.params.id]);}
 await run('UPDATE users SET display_name=COALESCE(?,display_name),role=COALESCE(?,role),is_active=COALESCE(?,is_active) WHERE id=?',[display_name,role,is_active,req.params.id]);res.json({ok:true});
});
app.put('/api/admin/permissions',requireAuth,requireAdmin,async(req,res)=>{
 const {user_id,category_id,can_view,can_create,can_edit,can_delete,can_archive}=req.body;
 await run(`INSERT INTO user_category_permissions(user_id,category_id,can_view,can_create,can_edit,can_delete,can_archive) VALUES(?,?,?,?,?,?,?)
 ON DUPLICATE KEY UPDATE can_view=VALUES(can_view),can_create=VALUES(can_create),can_edit=VALUES(can_edit),can_delete=VALUES(can_delete),can_archive=VALUES(can_archive)`,[user_id,category_id,!!can_view,!!can_create,!!can_edit,!!can_delete,!!can_archive]);
 res.json({ok:true});
});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({message:'خطای داخلی سرور.'});});
const port=Number(process.env.PORT||3100);
server.listen(port,'0.0.0.0',()=>console.log(`Rasa Ertebat API listening on ${port}`));