const btn = document.getElementById("open") as HTMLButtonElement;

btn.addEventListener("click", async () => {
  try {
    await chrome.runtime.openOptionsPage();
  } catch {
    window.open(chrome.runtime.getURL("ui/app.html"));
  }
});

