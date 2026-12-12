-- An issue's place in the list's Manual ordering: lower comes first. A drop between two issues takes the number halfway
-- between theirs, so the column is REAL; the app renumbers a group when two neighbors get too close.
ALTER TABLE issues ADD COLUMN sort_order REAL;

-- Existing issues start in the default (priority) ordering: urgent first, then newest first within a priority.
UPDATE issues SET sort_order = (
  SELECT position FROM (
    SELECT number, row_number() OVER (
      ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, number DESC
    ) AS position FROM issues
  ) AS ranked WHERE ranked.number = issues.number
);

-- A new issue with no place goes above every other, so it shows at the top of its group.
CREATE TRIGGER place_new_issue AFTER INSERT ON issues WHEN NEW.sort_order IS NULL
BEGIN
  UPDATE issues SET sort_order = coalesce((SELECT min(sort_order) FROM issues WHERE number IS NOT NEW.number), 1) - 1 WHERE number = NEW.number;
END;
