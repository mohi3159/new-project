const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const port = process.env.PORT || 3000;
const publicDir = path.join(__dirname, 'public');

const catalog = [
  { id: 'p1', name: 'Milk 1L', price: 2.49, stock: 40, etaMinutes: 10, category: 'Dairy' },
  { id: 'p2', name: 'Bread Loaf', price: 1.99, stock: 35, etaMinutes: 12, category: 'Bakery' },
  { id: 'p3', name: 'Bananas 1kg', price: 1.79, stock: 60, etaMinutes: 9, category: 'Fruits' },
  { id: 'p4', name: 'Eggs (12 pack)', price: 3.59, stock: 25, etaMinutes: 11, category: 'Dairy' },
  { id: 'p5', name: 'Instant Noodles', price: 0.99, stock: 120, etaMinutes: 8, category: 'Snacks' },
  { id: 'p6', name: 'Orange Juice', price: 2.99, stock: 20, etaMinutes: 13, category: 'Beverages' }
];

const carts = new Map();
const orders = [];

function getOrCreateCart(userId) {
  if (!carts.has(userId)) carts.set(userId, []);
  return carts.get(userId);
}

function cartSummary(cart) {
  const items = cart.map((item) => {
    const product = catalog.find((p) => p.id === item.productId);
    return {
      productId: item.productId,
      name: product.name,
      qty: item.qty,
      price: product.price,
      lineTotal: Number((product.price * item.qty).toFixed(2)),
      etaMinutes: product.etaMinutes
    };
  });

  const subtotal = Number(items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
  const deliveryFee = subtotal >= 15 ? 0 : 1.99;
  const total = Number((subtotal + deliveryFee).toFixed(2));
  const estimatedDeliveryMinutes = items.length ? Math.max(...items.map((i) => i.etaMinutes)) + 7 : 0;

  return { items, subtotal, deliveryFee, total, estimatedDeliveryMinutes };
}

function sendJson(res, code, payload) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e6) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function routeApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/products') return sendJson(res, 200, catalog);

  let match = pathname.match(/^\/api\/cart\/([^/]+)$/);
  if (req.method === 'GET' && match) {
    const cart = getOrCreateCart(decodeURIComponent(match[1]));
    return sendJson(res, 200, cartSummary(cart));
  }

  match = pathname.match(/^\/api\/cart\/([^/]+)\/items$/);
  if (req.method === 'POST' && match) {
    return parseBody(req)
      .then(({ productId, qty }) => {
        const product = catalog.find((p) => p.id === productId);
        if (!product) return sendJson(res, 404, { error: 'Product not found' });
        if (!Number.isInteger(qty) || qty <= 0) return sendJson(res, 400, { error: 'Quantity must be a positive integer' });

        const cart = getOrCreateCart(decodeURIComponent(match[1]));
        const existing = cart.find((i) => i.productId === productId);
        const nextQty = (existing?.qty || 0) + qty;

        if (nextQty > product.stock) return sendJson(res, 400, { error: 'Insufficient stock' });

        if (existing) existing.qty = nextQty;
        else cart.push({ productId, qty });

        return sendJson(res, 201, cartSummary(cart));
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  match = pathname.match(/^\/api\/cart\/([^/]+)\/items\/([^/]+)$/);
  if (match && (req.method === 'PATCH' || req.method === 'DELETE')) {
    const userId = decodeURIComponent(match[1]);
    const productId = decodeURIComponent(match[2]);
    const cart = getOrCreateCart(userId);
    const index = cart.findIndex((i) => i.productId === productId);

    if (req.method === 'DELETE') {
      const filtered = cart.filter((i) => i.productId !== productId);
      carts.set(userId, filtered);
      return sendJson(res, 200, cartSummary(filtered));
    }

    return parseBody(req)
      .then(({ qty }) => {
        if (!Number.isInteger(qty) || qty < 0) return sendJson(res, 400, { error: 'Quantity must be an integer >= 0' });
        if (index === -1) return sendJson(res, 404, { error: 'Item not in cart' });

        if (qty === 0) {
          cart.splice(index, 1);
        } else {
          const product = catalog.find((p) => p.id === productId);
          if (qty > product.stock) return sendJson(res, 400, { error: 'Insufficient stock' });
          cart[index].qty = qty;
        }

        return sendJson(res, 200, cartSummary(cart));
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  match = pathname.match(/^\/api\/checkout\/([^/]+)$/);
  if (req.method === 'POST' && match) {
    return parseBody(req)
      .then(({ address, paymentMethod }) => {
        if (!address || !paymentMethod) return sendJson(res, 400, { error: 'Address and payment method are required' });

        const userId = decodeURIComponent(match[1]);
        const cart = getOrCreateCart(userId);
        if (!cart.length) return sendJson(res, 400, { error: 'Cart is empty' });

        for (const item of cart) {
          const product = catalog.find((p) => p.id === item.productId);
          if (item.qty > product.stock) return sendJson(res, 400, { error: `Not enough stock for ${product.name}` });
        }

        for (const item of cart) {
          const product = catalog.find((p) => p.id === item.productId);
          product.stock -= item.qty;
        }

        const summary = cartSummary(cart);
        const order = {
          id: `ORD-${Date.now()}`,
          userId,
          ...summary,
          address,
          paymentMethod,
          status: 'Placed',
          createdAt: new Date().toISOString()
        };

        orders.push(order);
        carts.set(userId, []);
        return sendJson(res, 201, order);
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  match = pathname.match(/^\/api\/orders\/([^/]+)$/);
  if (req.method === 'GET' && match) {
    const userId = decodeURIComponent(match[1]);
    return sendJson(res, 200, orders.filter((o) => o.userId === userId));
  }

  return false;
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (pathname.startsWith('/api/')) {
    const handled = routeApi(req, res, pathname);
    if (handled === false) sendJson(res, 404, { error: 'Not found' });
    return;
  }

  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.normalize(path.join(publicDir, requestedPath));

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      fs.readFile(path.join(publicDir, 'index.html'), (indexErr, indexData) => {
        if (indexErr) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': contentTypes['.html'] });
        res.end(indexData);
      });
      return;
    }

    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(port, () => {
  console.log(`Quick commerce app running at http://localhost:${port}`);
});
