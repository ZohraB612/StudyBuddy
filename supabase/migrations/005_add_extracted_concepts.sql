-- Add extracted_concepts column to store AI-analyzed concepts from slides
-- This supports dynamic quiz generation based on slide content

ALTER TABLE uploads ADD COLUMN extracted_concepts JSONB DEFAULT '[]';

-- Index for concept searches
CREATE INDEX idx_uploads_extracted_concepts ON uploads USING GIN(extracted_concepts);

-- Update the trigger function to also consider concepts when updating counts
CREATE OR REPLACE FUNCTION update_module_slide_count()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE modules 
        SET slide_files_count = (
            SELECT COUNT(*) 
            FROM uploads 
            WHERE module_id = NEW.module_id
        )
        WHERE id = NEW.module_id;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE modules 
        SET slide_files_count = (
            SELECT COUNT(*) 
            FROM uploads 
            WHERE module_id = OLD.module_id
        )
        WHERE id = OLD.module_id;
        RETURN OLD;
    ELSIF TG_OP = 'UPDATE' THEN
        -- If concepts were updated, we might want to trigger some recalculation
        -- For now, just ensure the count is still accurate
        UPDATE modules 
        SET slide_files_count = (
            SELECT COUNT(*) 
            FROM uploads 
            WHERE module_id = NEW.module_id
        )
        WHERE id = NEW.module_id;
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Update trigger to include UPDATE operations
DROP TRIGGER update_module_slide_count_trigger ON uploads;

CREATE TRIGGER update_module_slide_count_trigger
    AFTER INSERT OR DELETE OR UPDATE ON uploads
    FOR EACH ROW EXECUTE FUNCTION update_module_slide_count();