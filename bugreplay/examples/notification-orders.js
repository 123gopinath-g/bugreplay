// Practice only. This file is not loaded by the application.
async function ordersExample() {
  const response = await fetch('/orders');
  if (!response.ok) {
    window.alert("Request failed. Please try again.");
    return;
  }
  return response.json();
}
