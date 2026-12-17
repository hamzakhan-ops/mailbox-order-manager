-- Runs once, on first container start. Integration tests use their own database
-- so they can truncate tables without touching your dev data.
CREATE DATABASE mailbox_orders_test OWNER mailbox;
