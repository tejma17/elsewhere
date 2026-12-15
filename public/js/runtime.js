const scripts = new Map();
export function loadScript(url) {
  if (!scripts.has(url))
    scripts.set(
      url,
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = url;
        script.onload = resolve;
        script.onerror = () => {
          scripts.delete(url);
          script.remove();
          reject(
            new Error(
              "A browser library could not load. Check your connection and retry.",
            ),
          );
        };
        document.head.append(script);
      }),
    );
  return scripts.get(url);
}
