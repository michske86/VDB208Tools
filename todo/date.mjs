export function formatTaskDate(date) {
  return date.split("-").reverse().join("/");
}

const belgianDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels", dateStyle: "short" });

export function taskCalendarDays(now = new Date()) {
  const today = belgianDate.format(now);
  const tomorrow = new Date(Date.parse(today + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
  return { today, tomorrow };
}

export function taskDeadlineGroup(task, { today, tomorrow }) {
  const date = task.deadline;
  if (!date) return { id: "none", rank: 4, title: "Geen deadline, maar hoe sneller hoe liever" };
  if (!task.done && date < today) return { id: "overdue", rank: 0, title: "Opgelet: te laat" };
  if (date === today) return { id: "today", rank: 1, title: "Vandaag afwerken", date };
  if (date === tomorrow) return { id: "tomorrow", rank: 2, title: "Tegen morgen", date };
  return { id: date, rank: 3, title: "Deadline: " + formatTaskDate(date), date };
}
