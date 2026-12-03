// The shared template is separate from every subscribing school's organization.
export const demoSchoolId = "haza-demo-school";
export const demoSourceSchoolId = "a27656e3-2305-4b45-b183-02840459e601";
export const demoActorId = "haza-demo-school-service";
export const demoGroups = ["learning", "grade1", "grade2", "grade3"] as const;
export type DemoGroup = typeof demoGroups[number];
