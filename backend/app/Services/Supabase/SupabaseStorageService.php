<?php

namespace App\Services\Supabase;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class SupabaseStorageService
{
    public function uploadAvatar(string $userId, UploadedFile $file): string
    {
        $bucket = $this->bucketName();
        $extension = match ($file->getMimeType()) {
            'image/png' => 'png',
            'image/webp' => 'webp',
            default => 'jpg',
        };

        $objectPath = "{$userId}/avatar-".now()->valueOf().".{$extension}";
        $uploadUrl = $this->objectEndpoint($bucket, $objectPath);

        $response = Http::timeout(15)
            ->withHeaders($this->serviceHeaders([
                'Content-Type' => $file->getMimeType() ?: 'application/octet-stream',
                'x-upsert' => 'true',
            ]))
            ->withBody($file->get(), $file->getMimeType() ?: 'application/octet-stream')
            ->post($uploadUrl);

        if (! $response->successful()) {
            throw new RuntimeException('Gagal mengunggah foto profil ke penyimpanan.');
        }

        return $this->publicObjectUrl($bucket, $objectPath);
    }

    public function removeByPublicUrl(?string $publicUrl): void
    {
        if (! $publicUrl) {
            return;
        }

        $bucket = $this->bucketName();
        $path = $this->extractObjectPath($publicUrl, $bucket);

        if ($path === null) {
            return;
        }

        Http::timeout(10)
            ->withHeaders($this->serviceHeaders())
            ->delete($this->objectEndpoint($bucket, $path));
    }

    public function extractObjectPath(string $publicUrl, ?string $bucket = null): ?string
    {
        $bucket ??= $this->bucketName();
        $encodedBucket = rawurlencode($bucket);
        $markers = [
            "/storage/v1/object/public/{$bucket}/",
            "/storage/v1/object/public/{$encodedBucket}/",
        ];

        foreach ($markers as $marker) {
            $position = strpos($publicUrl, $marker);
            if ($position !== false) {
                $rawPath = substr($publicUrl, $position + strlen($marker));
                $cleanPath = strtok($rawPath, '?#') ?: '';

                return $cleanPath !== '' ? rawurldecode($cleanPath) : null;
            }
        }

        return null;
    }

    private function bucketName(): string
    {
        return (string) config('services.supabase.avatar_bucket', 'avatars.');
    }

    private function baseUrl(): string
    {
        $url = rtrim((string) config('services.supabase.url', ''), '/');
        if ($url === '') {
            throw new RuntimeException('SUPABASE_URL belum dikonfigurasi.');
        }

        return $url;
    }

    private function objectEndpoint(string $bucket, string $objectPath): string
    {
        $encodedPath = implode('/', array_map('rawurlencode', explode('/', ltrim($objectPath, '/'))));

        return $this->baseUrl().'/storage/v1/object/'.rawurlencode($bucket).'/'.$encodedPath;
    }

    private function publicObjectUrl(string $bucket, string $objectPath): string
    {
        $encodedPath = implode('/', array_map('rawurlencode', explode('/', ltrim($objectPath, '/'))));

        return $this->baseUrl().'/storage/v1/object/public/'.rawurlencode($bucket).'/'.$encodedPath;
    }

    /**
     * @param  array<string, string>  $extra
     * @return array<string, string>
     */
    private function serviceHeaders(array $extra = []): array
    {
        $serviceKey = (string) config('services.supabase.service_role_key', '');
        if ($serviceKey === '') {
            throw new RuntimeException('SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi.');
        }

        return array_merge([
            'apikey' => $serviceKey,
            'Authorization' => "Bearer {$serviceKey}",
        ], $extra);
    }
}
