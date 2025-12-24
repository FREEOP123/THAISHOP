const { createClient } = require('@supabase/supabase-js');
const { Pool } = require('pg');
require('dotenv').config();

// Supabase Client สำหรับการจัดการ Storage และ Query ทั่วไป
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);

// PG Pool สำหรับ connect-pg-simple (Session Persistence)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false } // จำเป็นสำหรับ Supabase/Render Connection
});

module.exports = { supabase, pool };