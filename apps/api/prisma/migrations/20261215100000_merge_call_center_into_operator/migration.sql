-- Call center and Operator are one role now. The CALL_CENTER enum value stays
-- (legacy, like CASHIER), but no account keeps it.
UPDATE "User" SET "role" = 'OPERATOR' WHERE "role" = 'CALL_CENTER';
