# CodeAlpha_EcommerceStore — NovaCart

Full Stack Development **Task 1** for the **CodeAlpha** internship.

A responsive full-stack e-commerce web application built with **HTML, CSS, JavaScript**, **Express.js (Node.js)**, and **SQLite (`node:sqlite`)**.

## Features
- **Product Listings**: 12 seeded products with category filters, live search, sorting (featured, price, rating), ratings, and stock badges.
- **Product Details Page**: Dedicated `/product.html?id=<id>` page with full description, specifications, stock indicator, quantity picker, and related items.
- **Shopping Cart**: Works for both guests (`localStorage`) and signed-in users (SQLite-persisted and auto-synced on login).
- **Promo Code & Order Processing**: Supports promo code `ALPHA10` (10% off), shipping/tax calculation, and atomic database transactions that create `orders` + `order_items` and decrement product stock.
- **Order History**: `/orders.html` displays past receipts, shipping address, payment method, and status badges.
- **User Registration & Login**: Salted `scrypt` password hashing with `timingSafeEqual` and `HttpOnly` + Bearer session tokens.

## Demo Credentials
- Customer: `alex@novacart.demo` / `Demo@1234`
- Admin: `admin@novacart.demo` / `Admin@1234`

## Quick Start
> Requires Node.js `>= 22.13.0` (built-in `node:sqlite`).

```bash
npm install
npm start
```
Open `http://localhost:3001` in your browser. The SQLite database (`data/store.db`) is auto-created and seeded on first run.

## Project Structure
```text
CodeAlpha_EcommerceStore/
├── db.js              # SQLite schema, password hashing, and seed data
├── server.js          # Express REST API & session authentication
├── package.json
└── public/
    ├── index.html     # Storefront catalog
    ├── product.html   # Product details page
    ├── cart.html      # Shopping cart & checkout
    ├── orders.html    # Order history
    ├── login.html     # Sign in / Register
    ├── app.js         # Shared frontend API & cart helpers
    ├── styles.css     # Responsive stylesheet
    └── images/        # Custom SVG product illustrations
```

## API Endpoints
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/products`, `GET /api/products/:id`, `POST /api/products` (admin)
- `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:productId`, `DELETE /api/cart/items/:productId`, `POST /api/cart/sync`
- `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`
