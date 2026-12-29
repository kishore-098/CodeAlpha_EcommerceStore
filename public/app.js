/* NovaCart — Shared Frontend Utilities */
const NovaCart = (() => {
  const TOKEN_KEY = 'novacart_token';
  const GUEST_CART_KEY = 'novacart_guest_cart';

  let currentUser = null;

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(value) {
    return '$' + Number(value || 0).toFixed(2);
  }

  function showToast(message, isError = false) {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast${isError ? ' error' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s';
      setTimeout(() => toast.remove(), 220);
    }, 2800);
  }

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const token = getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(url, {
      ...options,
      headers,
      body: options.body && typeof options.body !== 'string'
        ? JSON.stringify(options.body)
        : options.body
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function getGuestCart() {
    try {
      const parsed = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveGuestCart(items) {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
  }

  function clearGuestCart() {
    localStorage.removeItem(GUEST_CART_KEY);
  }

  function renderHeader(activePage = 'shop') {
    const slot = document.getElementById('site-header');
    if (!slot) return;
    const initials = currentUser
      ? currentUser.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
      : '';

    slot.innerHTML = `
      <header class="site-header">
        <div class="container nav-inner">
          <a href="/index.html" class="brand">
            <span class="brand-mark">N</span>
            <span>NovaCart</span>
          </a>
          <nav class="nav-links">
            <a href="/index.html" class="nav-link ${activePage === 'shop' ? 'active' : ''}">Shop</a>
            <a href="/orders.html" class="nav-link ${activePage === 'orders' ? 'active' : ''}">Orders</a>
            <a href="/cart.html" class="nav-link ${activePage === 'cart' ? 'active' : ''}">Cart</a>
          </nav>
          <div class="nav-actions">
            <a href="/cart.html" class="cart-btn" aria-label="Shopping cart">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></svg>
              <span>Cart</span>
              <span class="cart-count" id="header-cart-count">0</span>
            </a>
            ${currentUser ? `
              <div class="user-pill" title="${escapeHtml(currentUser.email)}">
                <span class="avatar-dot">${escapeHtml(initials)}</span>
                <span>${escapeHtml(currentUser.name.split(' ')[0])}</span>
              </div>
              <button class="btn btn-ghost btn-sm" id="logout-btn" type="button">Log out</button>
            ` : `
              <a href="/login.html" class="btn btn-dark btn-sm">Sign in</a>
            `}
          </div>
        </div>
      </header>
    `;

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        try {
          await api('/api/auth/logout', { method: 'POST' });
        } catch {}
        setToken('');
        currentUser = null;
        showToast('Signed out.');
        window.location.href = '/index.html';
      });
    }
  }

  function renderFooter() {
    const slot = document.getElementById('site-footer');
    if (!slot) return;
    slot.innerHTML = `
      <footer class="site-footer">
        <div class="container footer-inner">
          <div><strong>NovaCart</strong> &mdash; CodeAlpha Full Stack Development Task 1</div>
          <div>Built with HTML, CSS, JavaScript, Express.js &amp; SQLite</div>
        </div>
      </footer>
    `;
  }

  async function updateCartBadge() {
    const badge = document.getElementById('header-cart-count');
    if (!badge) return;
    if (currentUser) {
      try {
        const data = await api('/api/cart');
        badge.textContent = String(data.itemCount || 0);
      } catch {
        badge.textContent = '0';
      }
    } else {
      const guest = getGuestCart();
      badge.textContent = String(guest.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0));
    }
  }

  async function addToCart(product, quantity = 1) {
    if (currentUser) {
      const data = await api('/api/cart/items', {
        method: 'POST',
        body: { productId: product.id, quantity }
      });
      const badge = document.getElementById('header-cart-count');
      if (badge) badge.textContent = String(data.itemCount || 0);
      showToast(`Added "${product.name}" to cart`);
      return data;
    }

    const items = getGuestCart();
    const existing = items.find((i) => i.productId === product.id);
    if (existing) {
      existing.quantity = Math.min(product.stock || 99, existing.quantity + quantity);
    } else {
      items.push({
        productId: product.id,
        quantity: Math.min(product.stock || 99, quantity),
        name: product.name,
        slug: product.slug,
        category: product.category,
        price: Number(product.price),
        stock: product.stock,
        imageUrl: product.imageUrl
      });
    }
    saveGuestCart(items);
    await updateCartBadge();
    showToast(`Added "${product.name}" to cart`);
  }

  async function init(activePage = 'shop') {
    try {
      const data = await api('/api/auth/me');
      currentUser = data.user || null;
      if (currentUser) {
        const guest = getGuestCart();
        if (guest.length > 0) {
          await api('/api/cart/sync', { method: 'POST', body: { items: guest } }).catch(() => {});
          clearGuestCart();
        }
      }
    } catch {
      currentUser = null;
    }
    renderHeader(activePage);
    renderFooter();
    await updateCartBadge();
    return currentUser;
  }

  return {
    init,
    api,
    escapeHtml,
    formatMoney,
    showToast,
    setToken,
    getUser: () => currentUser,
    getGuestCart,
    saveGuestCart,
    clearGuestCart,
    updateCartBadge,
    addToCart
  };
})();
