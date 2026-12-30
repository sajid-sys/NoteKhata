<!DOCTYPE html>
<html lang="en" class="h-full antialiased">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ $title }}</title>
    <meta name="description" content="{{ $description }}">
    @if (App\Support\DemoAccounts::enabled())
        <meta name="demo-sign-in">
    @endif
    <link rel="icon" href="/favicon.ico" sizes="any">
    @viteReactRefresh
    @vite('resources/js/app.tsx')
</head>
<body class="min-h-full flex flex-col">
    <div id="app" style="display: contents">{!! $content !!}</div>
</body>
</html>
