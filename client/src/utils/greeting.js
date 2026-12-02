/**
 * Return the local device time-of-day greeting:
 * - 00:00–04:59: "Good night"
 * - 05:00–11:59: "Good morning"
 * - 12:00–16:59: "Good afternoon"
 * - 17:00–23:59: "Good evening"
 */
export const getLocalGreeting = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  const hour = Number.isNaN(d.getTime()) ? new Date().getHours() : d.getHours();
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};
