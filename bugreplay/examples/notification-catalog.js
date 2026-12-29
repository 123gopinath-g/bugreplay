// Practice only. This file is not loaded by the application.
function catalogExample(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    window.alert("Invalid data. Please try again.");
    return;
  }
}
