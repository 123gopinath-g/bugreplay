// Practice only. This file is not loaded by the application.
async function ordersExample() {
  const response = await fetch('/orders');
  return response.json();
}
