--
-- PostgreSQL database dump
--

\restrict fixture

-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: courtside; Type: DATABASE; Schema: -; Owner: -
--

CREATE DATABASE courtside WITH TEMPLATE = template0 ENCODING = 'UTF8' LOCALE_PROVIDER = libc LOCALE = 'en_US.utf8';


\unrestrict fixture
\connect courtside
\restrict fixture

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: DATABASE courtside; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON DATABASE courtside IS 'club database';


--
-- Name: courtside; Type: DATABASE PROPERTIES; Schema: -; Owner: -
--

ALTER DATABASE courtside CONNECTION LIMIT = 50;
ALTER DATABASE courtside SET work_mem TO '8MB';
ALTER ROLE reporting IN DATABASE courtside SET search_path TO '$user', 'public';


\unrestrict fixture
\connect courtside
\restrict fixture

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: btree_gist; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;


--
-- Name: EXTENSION btree_gist; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION btree_gist IS 'support for indexing common datatypes in GiST';


--
-- Name: DATABASE courtside; Type: ACL; Schema: -; Owner: -
--

REVOKE CONNECT,TEMPORARY ON DATABASE courtside FROM PUBLIC;
GRANT CONNECT ON DATABASE courtside TO ops_monitor;
GRANT CREATE ON DATABASE courtside TO reporting;


--
-- PostgreSQL database dump complete
--

\unrestrict fixture