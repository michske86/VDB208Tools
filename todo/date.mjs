export function formatTaskDate(date) {
  return date.split("-").reverse().join("/");
}
