import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';
dotenv.config();
const [username,password,displayName='مدیر اصلی']=process.argv.slice(2);
if(!username||!password){console.error('Usage: node backend/seed-admin.js <username> <password> [display name]');process.exit(1);}
const hash=await bcrypt.hash(password,12);
try{
 await pool.execute('INSERT INTO users(username,display_name,password_hash,role) VALUES(?,?,?,"owner")',[username,displayName,hash]);
 console.log('Owner account created.');
}catch(e){console.error('Could not create owner:',e.message);process.exitCode=1;}
finally{await pool.end();}
