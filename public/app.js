const userId = 'demo-user';

const productsEl = document.getElementById('products');
const cartItemsEl = document.getElementById('cartItems');
const totalsEl = document.getElementById('totals');
const checkoutForm = document.getElementById('checkoutForm');
const ordersEl = document.getElementById('orders');

async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function loadProducts() {
  const products = await request('/api/products');
  productsEl.innerHTML = products
    .map(
      (p) => `
      <div class="card">
        <h4>${p.name}</h4>
        <p>$${p.price.toFixed(2)} • ${p.category}</p>
        <p>Stock: ${p.stock}</p>
        <small>ETA ${p.etaMinutes} min</small><br/><br/>
        <button onclick="addToCart('${p.id}')">Add to cart</button>
      </div>`
    )
    .join('');
}

async function addToCart(productId) {
  try {
    await request(`/api/cart/${userId}/items`, {
      method: 'POST',
      body: JSON.stringify({ productId, qty: 1 })
    });
    await refresh();
  } catch (e) {
    alert(e.message);
  }
}

async function updateQty(productId, qty) {
  try {
    await request(`/api/cart/${userId}/items/${productId}`, {
      method: 'PATCH',
      body: JSON.stringify({ qty })
    });
    await refresh();
  } catch (e) {
    alert(e.message);
  }
}

async function removeItem(productId) {
  await request(`/api/cart/${userId}/items/${productId}`, { method: 'DELETE' });
  await refresh();
}

async function loadCart() {
  const cart = await request(`/api/cart/${userId}`);
  cartItemsEl.innerHTML = cart.items.length
    ? cart.items
        .map(
          (item) => `
      <div class="cart-item">
        <strong>${item.name}</strong>
        <div class="qty">
          <button onclick="updateQty('${item.productId}', ${item.qty - 1})">-</button>
          <span>${item.qty}</span>
          <button onclick="updateQty('${item.productId}', ${item.qty + 1})">+</button>
          <button onclick="removeItem('${item.productId}')">Remove</button>
        </div>
        <small>$${item.lineTotal.toFixed(2)}</small>
      </div>`
        )
        .join('')
    : '<p>Your cart is empty.</p>';

  totalsEl.innerHTML = `
    <p>Subtotal: <strong>$${cart.subtotal.toFixed(2)}</strong></p>
    <p>Delivery Fee: <strong>$${cart.deliveryFee.toFixed(2)}</strong></p>
    <p>Total: <strong>$${cart.total.toFixed(2)}</strong></p>
    <p>Estimated delivery: <strong>${cart.estimatedDeliveryMinutes} min</strong></p>
  `;
}

async function loadOrders() {
  const orders = await request(`/api/orders/${userId}`);
  ordersEl.innerHTML = orders.length
    ? orders
        .map(
          (o) => `
      <div class="order">
        <strong>${o.id}</strong> - $${o.total.toFixed(2)}<br/>
        <small>${new Date(o.createdAt).toLocaleString()} | ${o.status}</small>
      </div>`
        )
        .join('')
    : '<p>No orders yet.</p>';
}

checkoutForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const address = document.getElementById('address').value;
  const paymentMethod = document.getElementById('paymentMethod').value;

  try {
    const order = await request(`/api/checkout/${userId}`, {
      method: 'POST',
      body: JSON.stringify({ address, paymentMethod })
    });
    alert(`Order ${order.id} placed successfully!`);
    checkoutForm.reset();
    await refresh();
  } catch (err) {
    alert(err.message);
  }
});

async function refresh() {
  await Promise.all([loadProducts(), loadCart(), loadOrders()]);
}

refresh();
