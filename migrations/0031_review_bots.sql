-- Whether a reviewer is a bot, as GitHub's review.user.type says (Bot), so a pull request lists its agents apart from
-- its people. Reviews stored before this column are read from their login: GitHub Apps' accounts end in [bot].
ALTER TABLE pull_request_reviews ADD COLUMN reviewer_bot INTEGER NOT NULL DEFAULT 0 CHECK (reviewer_bot IN (0, 1));
UPDATE pull_request_reviews SET reviewer_bot = 1 WHERE reviewer LIKE '%[bot]';
