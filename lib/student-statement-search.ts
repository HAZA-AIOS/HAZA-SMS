// Matches the active-placement and withdrawn home-campus rules at the statement endpoint.
export const statementSearchSQL = `WITH eligible AS (
  SELECT DISTINCT e.student_id,e.campus_id FROM enrollments e
  JOIN students s ON s.id=e.student_id AND s.organization_id=?1
  WHERE e.organization_id=?1 AND e.status='active' AND s.enrollment_status NOT IN ('archived','withdrawn')
    AND (?2='' OR e.campus_id=?2)
  UNION
  SELECT s.id,s.home_campus_id FROM students s WHERE s.organization_id=?1
    AND s.enrollment_status IN ('archived','withdrawn') AND (?2='' OR s.home_campus_id=?2)
) SELECT s.id, s.admission_number, trim(s.first_name||' '||coalesce(s.last_name,'')) student,
  s.enrollment_status status,c.id campus_id,c.name campus FROM eligible e
  JOIN students s ON s.id=e.student_id AND s.organization_id=?1
  JOIN campuses c ON c.id=e.campus_id AND c.organization_id=?1
  WHERE instr(lower(s.first_name||' '||coalesce(s.last_name,'')||' '||s.admission_number),lower(?3))>0
  ORDER BY student,s.admission_number,c.name,c.id,s.id LIMIT 26 OFFSET ?4`;
