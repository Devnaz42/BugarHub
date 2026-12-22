#!/usr/bin/env sh
set -eu

PORT="${PORT:-8080}"

sed -ri "s/Listen [0-9]+/Listen ${PORT}/g" /etc/apache2/ports.conf
sed -ri "s/<VirtualHost \*:[0-9]+>/<VirtualHost *:${PORT}>/g" /etc/apache2/sites-available/000-default.conf

mkdir -p storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs bootstrap/cache
php artisan config:clear >/dev/null 2>&1 || true
php artisan route:cache >/dev/null 2>&1 || true
chown -R www-data:www-data storage bootstrap/cache

exec apache2-foreground
