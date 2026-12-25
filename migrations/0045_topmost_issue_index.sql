-- place_new_issue puts a new issue above the topmost one, found here instead of by reading every issue: an import adds
-- them one by one, so each imported issue used to read all the others.
CREATE INDEX issues_by_sort_order ON issues (sort_order);
