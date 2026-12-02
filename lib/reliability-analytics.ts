const DAY_MS = 86_400_000;

export type CapacityPoint = { at: number; value: number };

export type CapacityForecast = {
  latestBytes: number | null;
  growthPerDay: number;
  predictedWarningAt: number | null;
  predictedLimitAt: number | null;
  daysToLimit: number | null;
  confidence: "insufficient" | "low" | "medium" | "high";
  trend: "insufficient" | "stable" | "growing" | "declining";
};

export type ReliabilityScoreInput = {
  uptimePercent: number | null;
  activeCritical: number;
  activeHigh: number;
  averageAcknowledgeMinutes: number | null;
  averageResolveMinutes: number | null;
  failureRatePercent: number | null;
  p95Ms: number | null;
  slowThresholdMs: number;
};

export type RecommendationInput = ReliabilityScoreInput & {
  checksTotal: number;
  performanceSamples: number;
  recentP95Ms: number | null;
  previousP95Ms: number | null;
  databaseDaysToLimit: number | null;
  storageDaysToLimit: number | null;
};

const round = (value: number, places = 1) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

export function startOfUtcDay(value = Date.now()) {
  const date = new Date(value);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function forecastCapacity(points: CapacityPoint[], budgetBytes: number, warningPercent: number): CapacityForecast {
  const valid = points
    .filter(point => Number.isFinite(point.at) && Number.isFinite(point.value) && point.value >= 0)
    .sort((a, b) => a.at - b.at);
  const latest = valid.at(-1)?.value ?? null;
  if (valid.length < 2 || latest === null || budgetBytes <= 0) {
    return { latestBytes: latest, growthPerDay: 0, predictedWarningAt: null, predictedLimitAt: null, daysToLimit: null, confidence: "insufficient", trend: "insufficient" };
  }
  const origin = valid[0].at;
  const coordinates = valid.map(point => ({ x: (point.at - origin) / DAY_MS, y: point.value }));
  const meanX = coordinates.reduce((sum, point) => sum + point.x, 0) / coordinates.length;
  const meanY = coordinates.reduce((sum, point) => sum + point.y, 0) / coordinates.length;
  const denominator = coordinates.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  const slope = denominator ? coordinates.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / denominator : 0;
  const stableBoundary = Math.max(1, budgetBytes * 0.00001);
  const trend = Math.abs(slope) <= stableBoundary ? "stable" : slope > 0 ? "growing" : "declining";
  const confidence = valid.length >= 14 ? "high" : valid.length >= 6 ? "medium" : "low";
  const targetTime = (target: number) => {
    if (slope <= stableBoundary || latest >= target) return latest >= target ? valid.at(-1)!.at : null;
    return valid.at(-1)!.at + ((target - latest) / slope) * DAY_MS;
  };
  const predictedWarningAt = targetTime(budgetBytes * warningPercent / 100);
  const predictedLimitAt = targetTime(budgetBytes);
  const daysToLimit = predictedLimitAt === null ? null : Math.max(0, Math.ceil((predictedLimitAt - valid.at(-1)!.at) / DAY_MS));
  return {
    latestBytes: latest,
    growthPerDay: Math.round(slope),
    predictedWarningAt: predictedWarningAt === null ? null : Math.round(predictedWarningAt),
    predictedLimitAt: predictedLimitAt === null ? null : Math.round(predictedLimitAt),
    daysToLimit,
    confidence,
    trend,
  };
}

export function calculateReliabilityScore(input: ReliabilityScoreInput) {
  if (input.uptimePercent === null) return null;
  const incidentHealth = Math.max(0, 100 - input.activeCritical * 25 - input.activeHigh * 12 - Math.min(15, (input.averageAcknowledgeMinutes ?? 0) / 4) - Math.min(18, (input.averageResolveMinutes ?? 0) / 30));
  const performanceHealth = input.failureRatePercent === null
    ? 100
    : Math.max(0, 100 - input.failureRatePercent * 8 - Math.max(0, ((input.p95Ms ?? 0) / Math.max(1, input.slowThresholdMs) - 1) * 20));
  return round(Math.max(0, Math.min(100, input.uptimePercent * 0.6 + incidentHealth * 0.25 + performanceHealth * 0.15)));
}

export function buildReliabilityRecommendations(input: RecommendationInput) {
  const recommendations: { priority: "critical" | "high" | "medium" | "low"; area: string; title: string; detail: string }[] = [];
  if (!input.checksTotal) recommendations.push({ priority: "high", area: "Reliability", title: "Establish a monitoring baseline", detail: "Enable automated checks and collect at least seven days of service history before relying on trends." });
  else if ((input.uptimePercent ?? 100) < 99.5) recommendations.push({ priority: "high", area: "Reliability", title: "Review recurring service degradation", detail: `Recorded availability is ${round(input.uptimePercent ?? 0, 2)}%, below the 99.5% operating target.` });
  if (input.activeCritical) recommendations.push({ priority: "critical", area: "Incidents", title: "Resolve critical incidents", detail: `${input.activeCritical} critical incident${input.activeCritical === 1 ? " is" : "s are"} still active and materially affects the reliability score.` });
  else if (input.activeHigh) recommendations.push({ priority: "high", area: "Incidents", title: "Close high-severity incidents", detail: `${input.activeHigh} high-severity incident${input.activeHigh === 1 ? " remains" : "s remain"} unresolved.` });
  if ((input.averageAcknowledgeMinutes ?? 0) > 15) recommendations.push({ priority: "medium", area: "Response", title: "Reduce acknowledgement time", detail: `Average acknowledgement is ${Math.round(input.averageAcknowledgeMinutes!)} minutes; assign an operator within 15 minutes.` });
  if ((input.averageResolveMinutes ?? 0) > 240) recommendations.push({ priority: "medium", area: "Recovery", title: "Improve recovery time", detail: `Average resolution is ${Math.round(input.averageResolveMinutes! / 60)} hours; review runbooks and rollback readiness.` });
  if (input.performanceSamples && (input.failureRatePercent ?? 0) > 2) recommendations.push({ priority: "high", area: "Performance", title: "Investigate failed dashboard requests", detail: `${round(input.failureRatePercent ?? 0)}% of measured requests failed during the selected period.` });
  if (input.recentP95Ms !== null && input.previousP95Ms !== null && input.previousP95Ms > 0 && input.recentP95Ms > input.previousP95Ms * 1.2) recommendations.push({ priority: "medium", area: "Performance", title: "Review a response-time regression", detail: `Recent p95 latency increased ${Math.round((input.recentP95Ms / input.previousP95Ms - 1) * 100)}% compared with the previous seven days.` });
  const nearestCapacity = [input.databaseDaysToLimit, input.storageDaysToLimit].filter((value): value is number => value !== null).sort((a, b) => a - b)[0];
  if (nearestCapacity !== undefined && nearestCapacity <= 90) recommendations.push({ priority: "high", area: "Capacity", title: "Expand capacity or reduce growth", detail: `A configured operating budget may be exhausted in about ${nearestCapacity} days at the current trend.` });
  else if (nearestCapacity !== undefined && nearestCapacity <= 180) recommendations.push({ priority: "medium", area: "Capacity", title: "Plan the next capacity review", detail: `A configured operating budget may be reached in about ${nearestCapacity} days.` });
  if (!recommendations.length) recommendations.push({ priority: "low", area: "Operations", title: "Maintain the current operating rhythm", detail: "No urgent reliability or capacity action is indicated. Continue scheduled checks, backups and incident review." });
  const order = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  return recommendations.sort((a, b) => order[a.priority] - order[b.priority]).slice(0, 8);
}
