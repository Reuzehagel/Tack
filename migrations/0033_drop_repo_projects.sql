-- A repository no longer belongs to a project (TCK-3): pull requests reach issues by the keys they mention, from every
-- repository, and Settings → GitHub brings in a repository's past pull requests on demand instead of on linking.
DROP INDEX github_repos_by_project;
ALTER TABLE github_repos DROP COLUMN project_id;
