// Presentation preference only; no trip data is persisted here.
(() => {
  // Dark palettes are being refined in the separate owner studio. Ignore old
  // saved dark preferences until that work is approved for the application.
  document.documentElement.dataset.theme = "light";
  document.documentElement.style.colorScheme = "light";
  const updateBrowserColor = () => document.querySelector('meta[name="theme-color"]')?.setAttribute("content", document.documentElement.dataset.theme === "light" ? "#edf6f6" : "#121e24");
  updateBrowserColor();
  const home = ["/", "/join", "/auth/callback"].includes(location.pathname);
  document.documentElement.dataset.bootPage = home ? "home" : "trip";
  if (home) {
    const photo = document.createElement("link");
    photo.rel = "preload";
    photo.as = "image";
    photo.href = matchMedia('(max-width:760px)').matches ? "/beta-assets/home-islands-mobile.webp" : "/beta-assets/home-islands-wide.webp";
    photo.fetchPriority = "high";
    document.head.append(photo);
  }
  // Body typography is optional; it must not hold the first paint behind Google Fonts.
  const fonts = document.createElement("link");
  fonts.rel = "stylesheet";
  fonts.href = "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap";
  fonts.media = "print";
  fonts.addEventListener("load", () => { fonts.media = "all"; }, { once: true });
  document.head.append(fonts);
  window.toggleElsewhereTheme = () => {
    document.documentElement.dataset.theme = "light";
    updateBrowserColor();
  };
})();
