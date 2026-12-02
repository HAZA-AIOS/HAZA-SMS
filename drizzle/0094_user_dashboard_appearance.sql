ALTER TABLE users ADD COLUMN dashboard_theme text NOT NULL DEFAULT 'dark' CHECK(dashboard_theme IN ('dark','original-mint','system'));
