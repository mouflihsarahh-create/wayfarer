-- pg_net belongs in the extensions schema, not public (its functions stay under net.*).
drop extension if exists pg_net;
create extension pg_net schema extensions;
