--
-- PostgreSQL database cluster dump
--

\restrict fixture

SET default_transaction_read_only = off;

SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;

--
-- Roles
--

CREATE ROLE courtside;
ALTER ROLE courtside WITH SUPERUSER INHERIT CREATEROLE CREATEDB LOGIN REPLICATION BYPASSRLS PASSWORD 'SCRAM-SHA-256$4096:fixture$fixture:fixture';
CREATE ROLE ops_monitor;
ALTER ROLE ops_monitor WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB LOGIN NOREPLICATION NOBYPASSRLS PASSWORD 'SCRAM-SHA-256$4096:fixture$fixture:fixture';
CREATE ROLE reporting;
ALTER ROLE reporting WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;

--
-- User Configurations
--

--
-- User Config "ops_monitor"
--

ALTER ROLE ops_monitor SET statement_timeout TO '5s';


--
-- Role memberships
--

GRANT pg_monitor TO ops_monitor WITH INHERIT TRUE GRANTED BY courtside;




\unrestrict fixture

--
-- PostgreSQL database cluster dump complete
--