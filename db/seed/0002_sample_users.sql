-- The people the sample issues are assigned to. No passwords: `pnpm dev-login` gives Ada one.
INSERT INTO users (id, email, name) VALUES
  ('ada', 'ada@tack.test', 'Ada Lovelace'),
  ('grace', 'grace@tack.test', 'Grace Hopper'),
  ('alan', 'alan@tack.test', 'Alan Turing');
