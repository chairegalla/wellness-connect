-- DropTable
DROP TABLE "video_no_show_checks";

-- AlterTable
ALTER TABLE "appointment_holds" DROP COLUMN "is_video", DROP COLUMN "doctor_id";
