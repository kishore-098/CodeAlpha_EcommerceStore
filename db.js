const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'store.db');
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, originalHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL,
      original_price REAL,
      rating REAL NOT NULL DEFAULT 4.5,
      review_count INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 10,
      badge TEXT,
      short_desc TEXT NOT NULL,
      description TEXT NOT NULL,
      specs_json TEXT NOT NULL DEFAULT '[]',
      image_url TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, product_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Confirmed',
      subtotal REAL NOT NULL,
      discount REAL NOT NULL DEFAULT 0,
      shipping REAL NOT NULL DEFAULT 0,
      tax REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      promo_code TEXT,
      shipping_name TEXT NOT NULL,
      shipping_email TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      shipping_city TEXT NOT NULL,
      shipping_postal TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      image_url TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)'
    );
    insertUser.run('Alex Rivera', 'alex@novacart.demo', hashPassword('Demo@1234'), 'customer');
    insertUser.run('NovaCart Admin', 'admin@novacart.demo', hashPassword('Admin@1234'), 'admin');
  }

  const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
  if (productCount === 0) {
    const products = [
      {
        slug: 'pulse-anc-headphones',
        name: 'Pulse ANC Wireless Headphones',
        category: 'Audio',
        price: 179.00,
        original_price: 229.00,
        rating: 4.8,
        review_count: 342,
        stock: 24,
        badge: 'Bestseller',
        short_desc: 'Adaptive noise cancellation with 40-hour battery life and spatial audio.',
        description: 'Engineered for deep focus and effortless travel, Pulse ANC pairs custom 40mm titanium drivers with hybrid active noise cancellation. Dual beamforming microphones keep calls crystal clear, while plush memory-foam earcups stay comfortable across long work sessions.',
        specs: ['Driver: 40mm Titanium', 'Battery: 40 hours (ANC on)', 'Connectivity: Bluetooth 5.4 & USB-C', 'Weight: 254g'],
        image_url: '/images/headphones.svg'
      },
      {
        slug: 'chrono-smartwatch-pro',
        name: 'Chrono Smartwatch Pro',
        category: 'Wearables',
        price: 249.00,
        original_price: 299.00,
        rating: 4.7,
        review_count: 218,
        stock: 16,
        badge: 'New',
        short_desc: 'AMOLED fitness & health companion with GPS, ECG, and 7-day battery.',
        description: 'Stay connected without pulling out your phone. Chrono Smartwatch Pro tracks workouts, sleep quality, heart-rate variability, and stress trends on an edge-to-edge sapphire AMOLED display housed in brushed anodized aluminum.',
        specs: ['Display: 1.9" LTPO AMOLED', 'Water Resistance: 5 ATM', 'Battery: Up to 7 days', 'Sensors: SpO2, HR, Dual-band GPS'],
        image_url: '/images/smartwatch.svg'
      },
      {
        slug: 'mechkey-75-keyboard',
        name: 'MechKey 75% Mechanical Keyboard',
        category: 'Electronics',
        price: 129.00,
        original_price: 159.00,
        rating: 4.9,
        review_count: 486,
        stock: 31,
        badge: 'Top Rated',
        short_desc: 'Hot-swappable gasket-mount keyboard with tactile switches and RGB.',
        description: 'Built inside a CNC aluminum frame with triple-mode wireless connectivity, MechKey 75% delivers a cushioned, thocky typing feel right out of the box. Swap switches in seconds and program custom macros via our web configurator.',
        specs: ['Layout: 75% Compact (82 keys)', 'Mounting: Gasket with silicone pad', 'Modes: 2.4GHz / BT 5.3 / USB-C', 'Battery: 4000mAh'],
        image_url: '/images/keyboard.svg'
      },
      {
        slug: 'lumina-desk-lamp',
        name: 'Lumina Architect Desk Lamp',
        category: 'Home & Desk',
        price: 89.00,
        original_price: 109.00,
        rating: 4.6,
        review_count: 129,
        stock: 18,
        badge: null,
        short_desc: 'Eye-care LED desk lamp with auto-dimming and wireless phone charger.',
        description: 'Reduce screen glare and eye fatigue with high-CRI full-spectrum lighting. The weighted base includes a Qi2 wireless charging pad and smooth touch sliders for brightness and color temperature from warm 2700K to crisp 6500K.',
        specs: ['CRI: 97+ Full Spectrum', 'Color Temp: 2700K – 6500K', 'Extra: 15W Wireless Charging Pad', 'Arm Reach: 52 cm'],
        image_url: '/images/lamp.svg'
      },
      {
        slug: 'aeropod-earbuds',
        name: 'AeroPod Studio Earbuds',
        category: 'Audio',
        price: 119.00,
        original_price: 149.00,
        rating: 4.5,
        review_count: 274,
        stock: 40,
        badge: 'Save 20%',
        short_desc: 'Pocketable hi-res earbuds with transparency mode and low latency.',
        description: 'AeroPod Studio brings punchy bass and crisp vocals into an ultra-light shell weighing just 4.5 grams per bud. IPX5 sweat resistance and instant multipoint pairing make them ideal for commuting, gym sessions, and video calls.',
        specs: ['Battery: 8h + 28h charging case', 'Codec: LDAC / AAC / SBC', 'Rating: IPX5 water resistant', 'Charging: USB-C & Wireless'],
        image_url: '/images/earbuds.svg'
      },
      {
        slug: 'apex-usb-c-hub',
        name: 'Apex 9-in-1 USB-C Hub',
        category: 'Accessories',
        price: 69.00,
        original_price: null,
        rating: 4.7,
        review_count: 193,
        stock: 52,
        badge: null,
        short_desc: '4K60 HDMI, 100W PD pass-through, Gigabit Ethernet, and SD card reader.',
        description: 'Transform a single laptop port into a full desktop workstation. Wrapped in precision-milled matte aluminum that dissipates heat efficiently, Apex delivers rock-solid display output and blazing 10Gbps data transfers.',
        specs: ['Video: 4K @ 60Hz HDMI 2.0', 'Power Delivery: Up to 100W', 'Network: 1Gbps RJ45', 'Ports: 2× USB-A 3.2, USB-C, SD/TF'],
        image_url: '/images/hub.svg'
      },
      {
        slug: 'nomad-tech-backpack',
        name: 'Nomad 22L Commuter Backpack',
        category: 'Accessories',
        price: 98.00,
        original_price: 120.00,
        rating: 4.8,
        review_count: 165,
        stock: 15,
        badge: 'Popular',
        short_desc: 'Weatherproof laptop backpack with hidden pockets and luggage pass-through.',
        description: 'Designed for daily hybrid commutes and weekend flights alike. Nomad features a suspended 16-inch laptop compartment, water-repellent recycled ballistic nylon, and an easy-access quick-stash pouch for headphones and chargers.',
        specs: ['Capacity: 22 Liters', 'Laptop Fit: Up to 16 inches', 'Material: 840D Recycled Nylon', 'Weight: 1.05 kg'],
        image_url: '/images/backpack.svg'
      },
      {
        slug: 'sonicbar-mini-speaker',
        name: 'SonicBar Mini Bluetooth Speaker',
        category: 'Audio',
        price: 79.00,
        original_price: 99.00,
        rating: 4.4,
        review_count: 98,
        stock: 27,
        badge: null,
        short_desc: '360-degree room-filling sound in a splash-proof knit-fabric cylinder.',
        description: 'Dual passive radiators produce warm, balanced audio far bigger than SonicBar Mini’s footprint. Pair two units in stereo mode or clip it to your bag for up to 18 hours of uninterrupted playback.',
        specs: ['Output: 24W RMS', 'Battery: 18 hours', 'Waterproof: IP67', 'Feature: True Wireless Stereo'],
        image_url: '/images/speaker.svg'
      },
      {
        slug: 'studio-4k-webcam',
        name: 'Clarity 4K Pro Webcam',
        category: 'Electronics',
        price: 139.00,
        original_price: 169.00,
        rating: 4.6,
        review_count: 147,
        stock: 20,
        badge: 'New',
        short_desc: 'Sony CMOS 4K sensor with AI auto-framing and magnetic privacy shutter.',
        description: 'Show up sharp in every video meeting, livestream, and demo recording. Clarity 4K Pro balances tricky backlighting automatically with HDR and captures natural voice tone through dual noise-reducing microphones.',
        specs: ['Resolution: 4K 30fps / 1080p 60fps', 'FOV: 78° / 90° adjustable', 'Mount: Universal clip + tripod thread', 'Privacy: Integrated magnetic shutter'],
        image_url: '/images/webcam.svg'
      },
      {
        slug: 'elevate-laptop-stand',
        name: 'Elevate Aluminum Laptop Stand',
        category: 'Home & Desk',
        price: 49.00,
        original_price: 65.00,
        rating: 4.8,
        review_count: 311,
        stock: 44,
        badge: 'Save 25%',
        short_desc: 'Ergonomic ventilated riser supporting laptops up to 17 inches.',
        description: 'Lift your screen to eye level and declutter your desk. Precision-cut silicone pads grip securely while open-bridge airflow keeps your laptop cool during heavy builds, renders, and gaming.',
        specs: ['Compatibility: 11" to 17" laptops', 'Material: 4mm Anodized Aluminum', 'Load Capacity: 10 kg', 'Finish: Matte Space Silver'],
        image_url: '/images/stand.svg'
      },
      {
        slug: 'glide-ergo-mouse',
        name: 'Glide Wireless Ergonomic Mouse',
        category: 'Electronics',
        price: 64.00,
        original_price: 79.00,
        rating: 4.7,
        review_count: 204,
        stock: 36,
        badge: null,
        short_desc: 'Sculpted thumb rest, whisper-quiet clicks, and 8000 DPI precision.',
        description: 'Engineered to reduce wrist strain across marathon coding days, Glide tracks smoothly on virtually any surface—including glass. Switch between three paired computers with one tap on the bottom button.',
        specs: ['Sensor: 8000 DPI Optical', 'Scroll: Magnetic Hyper-Scroll wheel', 'Battery: 70 days per USB-C charge', 'Multi-device: Up to 3 hosts'],
        image_url: '/images/mouse.svg'
      },
      {
        slug: 'zen-desk-mat',
        name: 'Zen Felt & Leather Desk Mat',
        category: 'Home & Desk',
        price: 42.00,
        original_price: null,
        rating: 4.9,
        review_count: 158,
        stock: 60,
        badge: 'Top Rated',
        short_desc: 'Merino wool felt desk pad with smooth vegan-leather cable strap.',
        description: 'Anchor your setup with warm texture and crisp boundaries. The oversized 900 × 400mm mat dampens keyboard acoustics while its anti-slip backing stays firmly planted.',
        specs: ['Size: 900 × 400 × 3 mm', 'Material: Merino wool felt blend', 'Backing: Natural anti-slip rubber', 'Edges: Stitched anti-fray'],
        image_url: '/images/deskmat.svg'
      }
    ];

    const insertProduct = db.prepare(`
      INSERT INTO products (
        slug, name, category, price, original_price, rating, review_count,
        stock, badge, short_desc, description, specs_json, image_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const p of products) {
      insertProduct.run(
        p.slug, p.name, p.category, p.price, p.original_price, p.rating,
        p.review_count, p.stock, p.badge, p.short_desc, p.description,
        JSON.stringify(p.specs), p.image_url
      );
    }
  }
}

initDatabase();

module.exports = {
  db,
  hashPassword,
  verifyPassword
};
