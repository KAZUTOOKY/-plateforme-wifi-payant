#!/bin/sh
set -eu

createdb --username="$POSTGRES_USER" wifi_platform_test
