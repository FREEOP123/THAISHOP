const multer = require('multer');

// ใช้ MemoryStorage เพื่อเก็บไฟล์ใน RAM ชั่วคราว แทนการเขียนลง Disk
// เพราะ Render จะลบไฟล์ทิ้งเมื่อ Deploy ใหม่
const storage = multer.memoryStorage();

const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // จำกัดขนาด 5MB
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('รองรับเฉพาะไฟล์รูปภาพเท่านั้น'));
        }
    }
});

module.exports = upload;