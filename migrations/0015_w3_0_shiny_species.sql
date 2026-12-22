-- File-only rollout; apply only with explicit owner release approval.
ALTER TABLE players ADD COLUMN shiny_species INTEGER NOT NULL DEFAULT 0;
CREATE INDEX players_shiny_species_board ON players(banned, shiny_species DESC, created_at ASC, account_id ASC);
