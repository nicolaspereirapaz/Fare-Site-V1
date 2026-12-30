const VOLTA = new Date("2027-01-04T00:00:00-03:00");

/** Horário especial de fim de ano; a partir da volta devolve null e vale o horário normal. */
export function specialHours(now = new Date()): string | null {
  return now < VOLTA ? "Quarta (30/12) até as 18h, quinta (31/12) até as 13h. Voltamos na segunda, 04/01, às 9h" : null;
}
