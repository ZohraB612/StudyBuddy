-- StudyBuddy File Uploads Migration
-- Add support for lecture slides and file uploads

-- Create uploads table for storing file metadata
CREATE TABLE uploads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    module_id UUID REFERENCES modules(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL, -- Path in Supabase Storage
    file_type TEXT NOT NULL, -- 'pdf', 'image', etc.
    file_size BIGINT,
    mime_type TEXT,
    extracted_text TEXT, -- OCR/extracted text from slides
    metadata JSONB DEFAULT '{}', -- Additional metadata (page count, dimensions, etc.)
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Add slide_files column to modules table to track associated files
ALTER TABLE modules ADD COLUMN slide_files_count INTEGER DEFAULT 0;

-- Create indexes for better performance
CREATE INDEX idx_uploads_user_id ON uploads(user_id);
CREATE INDEX idx_uploads_module_id ON uploads(module_id);
CREATE INDEX idx_uploads_file_type ON uploads(file_type);
CREATE INDEX idx_uploads_created_at ON uploads(created_at DESC);

-- Function to update module slide count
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
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Trigger to update module slide count when uploads change
CREATE TRIGGER update_module_slide_count_trigger
    AFTER INSERT OR DELETE ON uploads
    FOR EACH ROW EXECUTE FUNCTION update_module_slide_count();

-- Enable RLS on uploads table
ALTER TABLE uploads ENABLE ROW LEVEL SECURITY;

-- RLS Policies for uploads
CREATE POLICY "Users can view own uploads" ON uploads
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own uploads" ON uploads
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own uploads" ON uploads
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own uploads" ON uploads
    FOR DELETE USING (auth.uid() = user_id);