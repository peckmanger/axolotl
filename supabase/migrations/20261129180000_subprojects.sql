-- Axolotl · sub-projects
--
-- A project can sit under another project. Codes follow the tree:
-- project 1, sub-projects 1.1 and 1.2, experiments 1.2-1, 1.2-2.
-- Safe to run more than once.

alter table public.projects add column if not exists parent_id uuid;
