# Planning with school-wide classes

The teaching-unit picker excluded classes whose campus or academic year was null,
even though Academics correctly presents these as school-wide / all-years classes.
The planning write validation also rejected them.

The picker and planning scope query now treat those nullable class restrictions as
shared, while each unit still records a concrete campus and academic year. Explicit
class restrictions, tenant boundaries, campus authorization and teacher assignment
checks remain in effect. No class records or layout dimensions change.

Validation: five SQLite-backed regression cases cover shared classes, explicit
scope mismatches, foreign organizations/subjects, archived classes, client filters
and exact teacher assignments. The three existing academic-planning checks pass.

The requested sample is one draft Grade 3 English unit, adapting selected England
Year 1 word-reading skills for ESL learners. The source and adaptation are recorded
in the unit, and its suggested four lessons remain an outline for user review.
