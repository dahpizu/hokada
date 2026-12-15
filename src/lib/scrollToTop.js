// Jump to the top of the page. Plain numbers work on every phone browser;
// older iPhones reject the { behavior: "instant" } option and do nothing.
export function scrollToTop() {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}
