-- Each service has its own database and cannot read the other one.
CREATE DATABASE payments;
CREATE DATABASE ledger;
CREATE DATABASE payments_test;
CREATE DATABASE ledger_test;
