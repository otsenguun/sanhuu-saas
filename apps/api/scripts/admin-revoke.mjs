#!/usr/bin/env node
/** Платформын админ эрх хураах: npm run admin:revoke -w @sanhuu/api -- <email> (дэлгэрэнгүй: admin-grant.mjs) */
import { setPlatformAdmin } from './admin-grant.mjs';

setPlatformAdmin(false, process.argv[2]).catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
