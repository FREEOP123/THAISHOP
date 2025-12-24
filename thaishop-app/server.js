const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcryptjs');
const path = require('path');
const { supabase, pool } = require('./config/db');
const upload = require('./middleware/upload');

// --- Middleware Setup ---
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Session Configuration (Persistence for Render)
const sessionMiddleware = session({
    store: new pgSession({ pool: pool, tableName: 'session', createTableIfMissing: true }),
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    secret: process.env.SESSION_SECRET || 'thaishop_ultimate_key_2025',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 } // 30 Days
});

app.use(sessionMiddleware);
io.use((socket, next) => sessionMiddleware(socket.request, {}, next));

// Global Middleware: ดึงข้อมูลผู้ใช้และแจ้งเตือน
app.use(async (req, res, next) => {
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    res.locals.user = req.session.user || null;
    if (req.session.user) {
        const { count } = await supabase.from('notifications').select('*', { count: 'exact', head: true }).eq('user_id', req.session.user.id).eq('is_read', false);
        // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
        res.locals.notifCount = count || 0;
    } else {
        res.locals.notifCount = 0;
    }
    next();
});

// --- ROUTES ---

// 1. หน้าหลัก และ ระบบค้นหา
app.get('/', async (req, res) => {
    const { q } = req.query;
    let query = supabase.from('products').select('*').order('created_at', { ascending: false });
    if (q) query = query.ilike('title', `%${q}%`);
    const { data: products } = await query;
    // แก้ไข: รวมเครื่องหมาย || และใส่ [] เพื่อกัน Error
    res.render('index', { products: products || [], searchTerm: q || '' });
});

// 2. รายละเอียดสินค้า และ ระบบรีวิว (ไม่มีรูปโปรไฟล์)
app.get('/product/:id', async (req, res) => {
    const { data: product } = await supabase.from('products').select(`*, seller:users!seller_id(username)`).eq('id', req.params.id).single();
    if (!product) return res.redirect('/');
    const { data: reviews } = await supabase.from('reviews').select(`*, user:users(username)`).eq('product_id', req.params.id).order('created_at', { ascending: false });
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    res.render('product-detail', { product, reviews: reviews || [] });
});

app.post('/product/:id/review', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    await supabase.from('reviews').insert([{ product_id: req.params.id, user_id: req.session.user.id, rating: req.body.rating, comment: req.body.comment }]);
    res.redirect(`/product/${req.params.id}`);
});

// 3. จัดการสินค้า (ลงขาย/แก้ไข/ลบ/สถานะ)
app.get('/add-product', (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    res.render('add-product');
});

app.post('/add-product', upload.single('image'), async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    let imageUrl = null;
    if (req.file) {
        const fileName = `prod_${Date.now()}_${req.file.originalname.replace(/\s+/g, '_')}`;
        const { error: upErr } = await supabase.storage.from('products').upload(fileName, req.file.buffer, { contentType: req.file.mimetype });
        if (!upErr) imageUrl = supabase.storage.from('products').getPublicUrl(fileName).data.publicUrl;
    }
    await supabase.from('products').insert([{ seller_id: req.session.user.id, title: req.body.title, price: req.body.price, description: req.body.description, image_url: imageUrl, status: 'active' }]);
    res.redirect('/');
});

app.get('/edit-product/:id', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { data: product } = await supabase.from('products').select('*').eq('id', req.params.id).single();
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    if (!product || product.seller_id !== req.session.user.id) return res.redirect('/');
    res.render('edit-product', { product });
});

app.post('/edit-product/:id', upload.single('image'), async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { data: product } = await supabase.from('products').select('*').eq('id', req.params.id).single();
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    if (!product || product.seller_id !== req.session.user.id) return res.redirect('/');

    let imageUrl = product.image_url;
    if (req.file) {
        if (product.image_url) await supabase.storage.from('products').remove([product.image_url.split('/').pop()]);
        const newFileName = `${Date.now()}_${req.file.originalname.replace(/\s+/g, '_')}`;
        const { error: upErr } = await supabase.storage.from('products').upload(newFileName, req.file.buffer, { contentType: req.file.mimetype });
        if (!upErr) imageUrl = supabase.storage.from('products').getPublicUrl(newFileName).data.publicUrl;
    }
    await supabase.from('products').update({ title: req.body.title, price: req.body.price, description: req.body.description, image_url: imageUrl }).eq('id', req.params.id);
    res.redirect(`/product/${req.params.id}`);
});

app.post('/toggle-status/:id', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    await supabase.from('products').update({ status: req.body.status }).eq('id', req.params.id).eq('seller_id', req.session.user.id);
    res.redirect('/');
});

app.post('/delete-product/:id', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { data: p } = await supabase.from('products').select('*').eq('id', req.params.id).single();
    if (p && p.seller_id === req.session.user.id) {
        if (p.image_url) await supabase.storage.from('products').remove([p.image_url.split('/').pop()]);
        await supabase.from('products').delete().eq('id', req.params.id);
    }
    res.redirect('/');
});

// 4. แชท (เริ่มทักแชท / รายการแชท / ส่งรูปภาพ)
app.get('/chat/start/:productId', async (req, res) => {
    if (!req.session || !req.session.user) return res.redirect('/login');
    const productId = req.params.productId;
    const userId = req.session.user.id;

    const { data: p } = await supabase.from('products').select('id, seller_id').eq('id', productId).single();
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    if (!p || p.seller_id === userId) return res.redirect('/');

    let { data: room } = await supabase.from('chat_rooms').select('id').eq('product_id', productId).eq('buyer_id', userId).maybeSingle();
    if (!room) {
        const { data: nr } = await supabase.from('chat_rooms').insert([{ product_id: productId, buyer_id: userId, seller_id: p.seller_id }]).select().single();
        room = nr;
    }
    res.redirect(`/chat/${room.id}`);
});

app.get('/chats', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { data: rooms } = await supabase.from('chat_rooms').select(`*, products(title, image_url), buyer:users!buyer_id(username), seller:users!seller_id(username)`).or(`buyer_id.eq.${req.session.user.id},seller_id.eq.${req.session.user.id}`).order('created_at', { ascending: false });
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    res.render('chat-list', { rooms: rooms || [] });
});

app.get('/chat/:roomId', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { data: room } = await supabase.from('chat_rooms').select('*, products(title)').eq('id', req.params.roomId).single();
    if (!room) return res.redirect('/chats');
    const { data: msgs } = await supabase.from('messages').select('*, sender:users(username)').eq('room_id', req.params.roomId).order('created_at', { ascending: true });
    // แก้ไข: รวมเครื่องหมาย || และใส่ []
    res.render('chat', { room, messages: msgs || [], userId: req.session.user.id });
});

app.post('/chat/upload-image', upload.single('chatImage'), async (req, res) => {
    if (!req.session.user || !req.file) return res.status(400).json({ error: 'No file' });
    const fileName = `chat_${Date.now()}_${req.session.user.id}`;
    const { error: upErr } = await supabase.storage.from('products').upload(fileName, req.file.buffer, { contentType: req.file.mimetype });
    if (upErr) return res.status(500).json({ error: upErr.message });
    const { data } = supabase.storage.from('products').getPublicUrl(fileName);
    res.json({ imageUrl: data.publicUrl });
});

// 5. แจ้งเตือน และ โปรไฟล์
app.get('/notifications', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { data: notifs } = await supabase.from('notifications').select('*').eq('user_id', req.session.user.id).order('created_at', { ascending: false });
    await supabase.from('notifications').update({ is_read: true }).eq('user_id', req.session.user.id);
    // แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
    res.render('notifications', { notifs: notifs || [] });
});

app.get('/profile', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { data: userData } = await supabase.from('users').select('*').eq('id', req.session.user.id).single();
    res.render('profile', { userData });
});

app.post('/profile/update', async (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    const { username } = req.body;
    await supabase.from('users').update({ username }).eq('id', req.session.user.id);
    req.session.user.username = username;
    res.redirect('/profile');
});

// 6. Authentication (Register/Login/Logout)
app.get('/register', (req, res) => res.render('register'));
app.post('/register', async (req, res) => {
    const hashed = await bcrypt.hash(req.body.password, 10);
    const { error } = await supabase.from('users').insert([{ username: req.body.username, email: req.body.email, password: hashed }]);
    if (error) return res.send('สมัครสมาชิกผิดพลาด: ' + error.message);
    res.redirect('/login');
});

app.get('/login', (req, res) => res.render('login'));
app.post('/login', async (req, res) => {
    const { data: user } = await supabase.from('users').select('*').eq('email', req.body.email).single();
    if (user && await bcrypt.compare(req.body.password, user.password)) {
        req.session.user = { id: user.id, username: user.username };
        return req.session.save(() => res.redirect('/'));
    }
    res.send('อีเมลหรือรหัสผ่านไม่ถูกต้อง <a href="/login">ลองใหม่</a>');
});

app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/');
});

// --- Socket.io เรียลไทม์ ---
io.on('connection', (socket) => {
    if (socket.request.session && socket.request.session.user) {
        const current = socket.request.session.user;
        socket.on('joinRoom', (roomId) => socket.join(roomId));
        socket.on('chatMessage', async ({ roomId, msg, imageUrl }) => {
            const { data: room } = await supabase.from('chat_rooms').select('buyer_id, seller_id').eq('id', roomId).single();
            const recipientId = (current.id === room.buyer_id) ? room.seller_id : room.buyer_id;
            // แก้ไข: รวมเครื่องหมาย || และ null ให้ถูกต้อง
            const { data: message, error } = await supabase.from('messages').insert([{ 
                room_id: roomId, sender_id: current.id, 
                content: msg || '', image_url: imageUrl || null 
            }]).select('*, sender:users(username)').single();
            
            if (!error) {
                io.to(roomId).emit('message', message);
                await supabase.from('notifications').insert([{ user_id: recipientId, content: imageUrl ? '📷 ส่งรูปภาพใหม่' : `💬 ข้อความใหม่`, link_url: `/chat/${roomId}` }]);
            }
        });
    }
});

// แก้ไข: รวมเครื่องหมาย || ให้ถูกต้อง
const PORT = process.env.PORT || 3000;
http.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));