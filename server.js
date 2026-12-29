const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { db, hashPassword, verifyPassword } = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const SESSION_TTL_DAYS = 7;

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// --- Helpers ---
function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at
  };
}

function formatProduct(row) {
  if (!row) return null;
  let specs = [];
  try {
    specs = JSON.parse(row.specs_json || '[]');
  } catch {
    specs = [];
  }
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    price: Number(row.price),
    originalPrice: row.original_price !== null ? Number(row.original_price) : null,
    rating: Number(row.rating),
    reviewCount: row.review_count,
    stock: row.stock,
    badge: row.badge,
    shortDesc: row.short_desc,
    description: row.description,
    specs,
    imageUrl: row.image_url,
    createdAt: row.created_at
  };
}

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

function getToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.novacart_token || null;
}

function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expiresAt
  );
  res.setHeader(
    'Set-Cookie',
    `novacart_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_DAYS * 86400}`
  );
  return token;
}

function clearSession(token, res) {
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  res.setHeader('Set-Cookie', 'novacart_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function attachUser(req, _res, next) {
  const token = getToken(req);
  if (!token) return next();
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);

  if (row && new Date(row.expires_at) > new Date()) {
    req.user = sanitizeUser(row);
    req.sessionToken = token;
  } else if (row) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  next();
}

function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function calculateTotals(items, promoCode) {
  const subtotal = roundCurrency(
    items.reduce((sum, item) => sum + item.price * item.quantity, 0)
  );
  const normalizedPromo = String(promoCode || '').trim().toUpperCase();
  let discount = 0;
  let appliedPromo = null;
  if (normalizedPromo === 'ALPHA10' && subtotal > 0) {
    discount = roundCurrency(subtotal * 0.1);
    appliedPromo = 'ALPHA10';
  }
  const taxable = Math.max(0, subtotal - discount);
  const shipping = subtotal === 0 || taxable >= 100 ? 0 : 9.99;
  const tax = roundCurrency(taxable * 0.08);
  const total = roundCurrency(taxable + shipping + tax);
  return { subtotal, discount, shipping, tax, total, promoCode: appliedPromo };
}

function getCartItemsForUser(userId) {
  const rows = db
    .prepare(
      `SELECT c.product_id, c.quantity, p.name, p.slug, p.category, p.price, p.stock, p.image_url
       FROM cart_items c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = ?
       ORDER BY c.updated_at DESC`
    )
    .all(userId);
  return rows.map((r) => ({
    productId: r.product_id,
    quantity: r.quantity,
    name: r.name,
    slug: r.slug,
    category: r.category,
    price: Number(r.price),
    stock: r.stock,
    imageUrl: r.image_url,
    lineTotal: roundCurrency(Number(r.price) * r.quantity)
  }));
}

app.use(attachUser);

// --- Health ---
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'NovaCart E-commerce Store' });
});

// --- Auth Routes ---
app.post('/api/auth/register', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (name.length < 2) {
    return res.status(400).json({ error: 'Name must be at least 2 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const result = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, email, hashPassword(password), 'customer');

  const user = db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?').get(result.lastInsertRowid);
  const token = createSession(user.id, res);
  res.status(201).json({ user: sanitizeUser(user), token });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  const row = db
    .prepare('SELECT id, name, email, role, password_hash, created_at FROM users WHERE email = ?')
    .get(email);

  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = createSession(row.id, res);
  res.json({ user: sanitizeUser(row), token });
});

app.post('/api/auth/logout', (req, res) => {
  clearSession(getToken(req), res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user || null });
});

// --- Product Routes ---
app.get('/api/products', (req, res) => {
  const category = String(req.query.category || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  const sort = String(req.query.sort || 'featured');

  const clauses = [];
  const params = [];

  if (category && category !== 'All') {
    clauses.push('category = ?');
    params.push(category);
  }
  if (q) {
    clauses.push('(LOWER(name) LIKE ? OR LOWER(short_desc) LIKE ? OR LOWER(category) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  let orderBy = 'id ASC';
  if (sort === 'price_asc') orderBy = 'price ASC';
  else if (sort === 'price_desc') orderBy = 'price DESC';
  else if (sort === 'rating') orderBy = 'rating DESC, review_count DESC';

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM products ${whereSql} ORDER BY ${orderBy}`)
    .all(...params);

  const categories = db
    .prepare('SELECT DISTINCT category FROM products ORDER BY category ASC')
    .all()
    .map((r) => r.category);

  res.json({
    products: rows.map(formatProduct),
    categories: ['All', ...categories]
  });
});

app.get('/api/products/:id', (req, res) => {
  const rawId = req.params.id;
  const row = /^\d+$/.test(rawId)
    ? db.prepare('SELECT * FROM products WHERE id = ?').get(Number(rawId))
    : db.prepare('SELECT * FROM products WHERE slug = ?').get(rawId);

  if (!row) {
    return res.status(404).json({ error: 'Product not found.' });
  }

  const related = db
    .prepare('SELECT * FROM products WHERE category = ? AND id != ? ORDER BY rating DESC LIMIT 4')
    .all(row.category, row.id)
    .map(formatProduct);

  res.json({ product: formatProduct(row), related });
});

app.post('/api/products', requireAuth, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  const name = String(req.body.name || '').trim();
  const category = String(req.body.category || '').trim();
  const price = Number(req.body.price);
  const stock = Number(req.body.stock ?? 10);
  const shortDesc = String(req.body.shortDesc || '').trim();
  const description = String(req.body.description || shortDesc).trim();
  const imageUrl = String(req.body.imageUrl || '/images/headphones.svg').trim();

  if (!name || !category || !Number.isFinite(price) || price <= 0) {
    return res.status(400).json({ error: 'Valid name, category, and positive price are required.' });
  }
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;
  const result = db
    .prepare(
      `INSERT INTO products (slug, name, category, price, stock, short_desc, description, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(slug, name, category, roundCurrency(price), Math.max(0, Math.floor(stock)), shortDesc || name, description || name, imageUrl);

  const created = db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ product: formatProduct(created) });
});

// --- Cart Routes ---
app.get('/api/cart', requireAuth, (req, res) => {
  const items = getCartItemsForUser(req.user.id);
  const totals = calculateTotals(items, req.query.promo);
  res.json({ items, totals, itemCount: items.reduce((s, i) => s + i.quantity, 0) });
});

app.post('/api/cart/items', requireAuth, (req, res) => {
  const productId = Number(req.body.productId);
  const delta = Math.max(1, Math.floor(Number(req.body.quantity) || 1));

  const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
  if (!product) {
    return res.status(404).json({ error: 'Product not found.' });
  }
  if (product.stock <= 0) {
    return res.status(400).json({ error: 'This item is currently out of stock.' });
  }

  const existing = db
    .prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?')
    .get(req.user.id, productId);
  const nextQty = Math.min(product.stock, (existing ? existing.quantity : 0) + delta);

  if (existing) {
    db.prepare("UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE user_id = ? AND product_id = ?").run(
      nextQty,
      req.user.id,
      productId
    );
  } else {
    db.prepare('INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)').run(
      req.user.id,
      productId,
      nextQty
    );
  }

  const items = getCartItemsForUser(req.user.id);
  res.json({ items, totals: calculateTotals(items, req.body.promo), itemCount: items.reduce((s, i) => s + i.quantity, 0) });
});

app.patch('/api/cart/items/:productId', requireAuth, (req, res) => {
  const productId = Number(req.params.productId);
  const quantity = Math.floor(Number(req.body.quantity));
  const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
  if (!product) {
    return res.status(404).json({ error: 'Product not found.' });
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(req.user.id, productId);
  } else {
    const clamped = Math.min(product.stock, quantity);
    const exists = db
      .prepare('SELECT 1 FROM cart_items WHERE user_id = ? AND product_id = ?')
      .get(req.user.id, productId);
    if (exists) {
      db.prepare("UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE user_id = ? AND product_id = ?").run(
        clamped,
        req.user.id,
        productId
      );
    } else if (clamped > 0) {
      db.prepare('INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)').run(
        req.user.id,
        productId,
        clamped
      );
    }
  }

  const items = getCartItemsForUser(req.user.id);
  res.json({ items, totals: calculateTotals(items, req.body.promo), itemCount: items.reduce((s, i) => s + i.quantity, 0) });
});

app.delete('/api/cart/items/:productId', requireAuth, (req, res) => {
  const productId = Number(req.params.productId);
  db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(req.user.id, productId);
  const items = getCartItemsForUser(req.user.id);
  res.json({ items, totals: calculateTotals(items, req.query.promo), itemCount: items.reduce((s, i) => s + i.quantity, 0) });
});

app.post('/api/cart/sync', requireAuth, (req, res) => {
  const guestItems = Array.isArray(req.body.items) ? req.body.items : [];
  for (const entry of guestItems) {
    const productId = Number(entry.productId);
    const qty = Math.floor(Number(entry.quantity) || 0);
    if (!Number.isInteger(productId) || qty <= 0) continue;
    const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
    if (!product || product.stock <= 0) continue;
    const existing = db
      .prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?')
      .get(req.user.id, productId);
    const nextQty = Math.min(product.stock, (existing ? existing.quantity : 0) + qty);
    if (existing) {
      db.prepare("UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE user_id = ? AND product_id = ?").run(
        nextQty,
        req.user.id,
        productId
      );
    } else {
      db.prepare('INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)').run(
        req.user.id,
        productId,
        nextQty
      );
    }
  }
  const items = getCartItemsForUser(req.user.id);
  res.json({ items, totals: calculateTotals(items), itemCount: items.reduce((s, i) => s + i.quantity, 0) });
});

// --- Order Routes ---
app.post('/api/orders', requireAuth, (req, res) => {
  const shippingName = String(req.body.shippingName || '').trim();
  const shippingEmail = String(req.body.shippingEmail || req.user.email).trim();
  const shippingAddress = String(req.body.shippingAddress || '').trim();
  const shippingCity = String(req.body.shippingCity || '').trim();
  const shippingPostal = String(req.body.shippingPostal || '').trim();
  const paymentMethod = String(req.body.paymentMethod || 'Card').trim();
  const promoCode = String(req.body.promoCode || '').trim();

  if (!shippingName || !shippingAddress || !shippingCity || !shippingPostal) {
    return res.status(400).json({ error: 'Please complete all shipping address fields.' });
  }

  const items = getCartItemsForUser(req.user.id);
  if (items.length === 0) {
    return res.status(400).json({ error: 'Your cart is empty.' });
  }

  for (const item of items) {
    if (item.quantity > item.stock) {
      return res.status(400).json({
        error: `Only ${item.stock} unit(s) of "${item.name}" remain in stock.`
      });
    }
  }

  const totals = calculateTotals(items, promoCode);
  const orderNumber = `NC-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  db.exec('BEGIN');
  try {
    const orderResult = db
      .prepare(
        `INSERT INTO orders (
          order_number, user_id, status, subtotal, discount, shipping, tax, total,
          promo_code, shipping_name, shipping_email, shipping_address, shipping_city,
          shipping_postal, payment_method
        ) VALUES (?, ?, 'Confirmed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        orderNumber,
        req.user.id,
        totals.subtotal,
        totals.discount,
        totals.shipping,
        totals.tax,
        totals.total,
        totals.promoCode,
        shippingName,
        shippingEmail,
        shippingAddress,
        shippingCity,
        shippingPostal,
        paymentMethod
      );

    const orderId = orderResult.lastInsertRowid;
    const insertItem = db.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, image_url)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const decrementStock = db.prepare(
      'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?'
    );

    for (const item of items) {
      const updated = decrementStock.run(item.quantity, item.productId, item.quantity);
      if (updated.changes === 0) {
        throw new Error(`Insufficient stock for ${item.name}`);
      }
      insertItem.run(orderId, item.productId, item.name, item.price, item.quantity, item.imageUrl);
    }

    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
    db.exec('COMMIT');

    const createdOrder = getOrderWithItems(orderId, req.user.id);
    res.status(201).json({ order: createdOrder });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err.message || 'Unable to process order.' });
  }
});

function getOrderWithItems(orderId, userId) {
  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
    .get(orderId, userId);
  if (!order) return null;
  const items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC')
    .all(order.id)
    .map((i) => ({
      productId: i.product_id,
      productName: i.product_name,
      unitPrice: Number(i.unit_price),
      quantity: i.quantity,
      imageUrl: i.image_url,
      lineTotal: roundCurrency(Number(i.unit_price) * i.quantity)
    }));

  return {
    id: order.id,
    orderNumber: order.order_number,
    status: order.status,
    subtotal: Number(order.subtotal),
    discount: Number(order.discount),
    shipping: Number(order.shipping),
    tax: Number(order.tax),
    total: Number(order.total),
    promoCode: order.promo_code,
    shippingName: order.shipping_name,
    shippingEmail: order.shipping_email,
    shippingAddress: order.shipping_address,
    shippingCity: order.shipping_city,
    shippingPostal: order.shipping_postal,
    paymentMethod: order.payment_method,
    createdAt: order.created_at,
    items
  };
}

app.get('/api/orders', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC')
    .all(req.user.id);
  const orders = rows.map((r) => getOrderWithItems(r.id, req.user.id)).filter(Boolean);
  res.json({ orders });
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const order = getOrderWithItems(Number(req.params.id), req.user.id);
  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  res.json({ order });
});

// Fallback for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.listen(PORT, () => {
  console.log(`NovaCart E-commerce Store running at http://localhost:${PORT}`);
});
