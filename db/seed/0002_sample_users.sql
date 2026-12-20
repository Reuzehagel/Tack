-- The people the sample issues are assigned to. No passwords: `pnpm dev-login` gives Ada one. Ada is the admin.
INSERT INTO users (id, email, name, is_admin) VALUES
  ('ada', 'ada@tack.test', 'Ada Lovelace', 1),
  ('grace', 'grace@tack.test', 'Grace Hopper', 0),
  ('alan', 'alan@tack.test', 'Alan Turing', 0);
