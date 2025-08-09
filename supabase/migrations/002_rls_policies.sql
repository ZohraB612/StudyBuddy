-- StudyBuddy RLS Policies Migration
-- Enable Row Level Security and create policies for all tables

-- Enable RLS on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE concepts ENABLE ROW LEVEL SECURITY;
ALTER TABLE concept_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE explanations ENABLE ROW LEVEL SECURITY;
ALTER TABLE confusion_events ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Users can view own profile" ON profiles
    FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile" ON profiles
    FOR INSERT WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile" ON profiles
    FOR UPDATE USING (auth.uid() = id);

-- Modules policies
CREATE POLICY "Users can view own modules" ON modules
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own modules" ON modules
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own modules" ON modules
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own modules" ON modules
    FOR DELETE USING (auth.uid() = user_id);

-- Notes policies
CREATE POLICY "Users can view own notes" ON notes
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own notes" ON notes
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own notes" ON notes
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own notes" ON notes
    FOR DELETE USING (auth.uid() = user_id);

-- Study sessions policies
CREATE POLICY "Users can view own study sessions" ON study_sessions
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own study sessions" ON study_sessions
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own study sessions" ON study_sessions
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own study sessions" ON study_sessions
    FOR DELETE USING (auth.uid() = user_id);

-- Concepts policies
CREATE POLICY "Users can view own concepts" ON concepts
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own concepts" ON concepts
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own concepts" ON concepts
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own concepts" ON concepts
    FOR DELETE USING (auth.uid() = user_id);

-- Concept links policies
CREATE POLICY "Users can view own concept links" ON concept_links
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own concept links" ON concept_links
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own concept links" ON concept_links
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own concept links" ON concept_links
    FOR DELETE USING (auth.uid() = user_id);

-- Resources policies
CREATE POLICY "Users can view own resources" ON resources
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own resources" ON resources
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own resources" ON resources
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own resources" ON resources
    FOR DELETE USING (auth.uid() = user_id);

-- Explanations policies
CREATE POLICY "Users can view own explanations" ON explanations
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own explanations" ON explanations
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own explanations" ON explanations
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own explanations" ON explanations
    FOR DELETE USING (auth.uid() = user_id);

-- Confusion events policies
CREATE POLICY "Users can view own confusion events" ON confusion_events
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own confusion events" ON confusion_events
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own confusion events" ON confusion_events
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own confusion events" ON confusion_events
    FOR DELETE USING (auth.uid() = user_id);