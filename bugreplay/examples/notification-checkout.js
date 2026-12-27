// Practice only. This file is not loaded by the application.
function checkoutExample(product) {
  if (product == null) {
    window.alert("Data unavailable. Please try again.");
    return;
  }
  return product.price;
}
