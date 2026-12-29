import jwt from 'jsonwebtoken';
export function requireAuth(req,res,next) {
  const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!token) return res.status(401).json({message:'ابتدا وارد حساب کاربری شوید.'});
  try { req.user=jwt.verify(token,process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({message:'نشست شما معتبر نیست؛ دوباره وارد شوید.'}); }
}
export function requireAdmin(req,res,next) {
  if(!['admin','owner'].includes(req.user.role)) return res.status(403).json({message:'دسترسی مدیر لازم است.'});
  next();
}