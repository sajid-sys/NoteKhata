<?php

namespace App\Support;

use App\Models\Report;

/**
 * Reminds CRs after 2 days and passes a report on after 3. It runs from the
 * scheduler, and whenever someone loads reports or notifications, so the
 * deadlines also hold on a host without a cron job.
 */
final class ReportDeadlines
{
    public static function apply(): void
    {
        if (! Report::unanswered()->exists() && ! Report::dueForReminder()->exists()) {
            return;
        }

        Exclusive::run(function () {
            // Passed on first, so nobody is reminded of a report they can no longer answer.
            Report::unanswered()->get()->each->forward('unanswered');
            Report::dueForReminder()->get()->each(function (Report $report) {
                $report->update(['reminded_at' => now()]);
                Notify::reminder($report);
            });
        });
    }
}
