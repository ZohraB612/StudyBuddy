-- StudyBuddy RPC Functions Migration
-- Create stored procedures and functions for the application

-- Function to get module statistics
CREATE OR REPLACE FUNCTION get_module_stats(module_id_param UUID)
RETURNS TABLE (
    module_id UUID,
    notes_count BIGINT,
    last_studied TIMESTAMPTZ
) 
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RETURN QUERY
    SELECT 
        ms.module_id,
        ms.notes_count,
        ms.last_studied
    FROM module_stats ms
    WHERE ms.module_id = module_id_param
    AND ms.user_id = auth.uid();
END;
$$;

-- Function to create or update a user profile
CREATE OR REPLACE FUNCTION upsert_profile(display_name_param TEXT)
RETURNS profiles
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    result_profile profiles;
BEGIN
    INSERT INTO profiles (id, display_name)
    VALUES (auth.uid(), display_name_param)
    ON CONFLICT (id) 
    DO UPDATE SET 
        display_name = display_name_param
    RETURNING * INTO result_profile;
    
    RETURN result_profile;
END;
$$;

-- Function to get user's learning progress summary
CREATE OR REPLACE FUNCTION get_learning_progress()
RETURNS TABLE (
    total_modules BIGINT,
    total_concepts BIGINT,
    understood_concepts BIGINT,
    learning_concepts BIGINT,
    unknown_concepts BIGINT,
    total_study_time INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RETURN QUERY
    SELECT 
        (SELECT COUNT(*) FROM modules WHERE user_id = auth.uid()) as total_modules,
        (SELECT COUNT(*) FROM concepts WHERE user_id = auth.uid()) as total_concepts,
        (SELECT COUNT(*) FROM concepts WHERE user_id = auth.uid() AND status = 'understood') as understood_concepts,
        (SELECT COUNT(*) FROM concepts WHERE user_id = auth.uid() AND status = 'learning') as learning_concepts,
        (SELECT COUNT(*) FROM concepts WHERE user_id = auth.uid() AND status = 'unknown') as unknown_concepts,
        (SELECT COALESCE(SUM(duration_minutes), 0) FROM study_sessions WHERE user_id = auth.uid()) as total_study_time;
END;
$$;

-- Function to search resources by query
CREATE OR REPLACE FUNCTION search_resources(query_param TEXT, resource_type_param TEXT DEFAULT NULL)
RETURNS TABLE (
    id UUID,
    type TEXT,
    url TEXT,
    title TEXT,
    metadata JSONB,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RETURN QUERY
    SELECT 
        r.id,
        r.type,
        r.url,
        r.title,
        r.metadata,
        r.created_at
    FROM resources r
    WHERE r.user_id = auth.uid()
    AND (query_param IS NULL OR r.title ILIKE '%' || query_param || '%' OR r.url ILIKE '%' || query_param || '%')
    AND (resource_type_param IS NULL OR r.type = resource_type_param)
    ORDER BY r.created_at DESC;
END;
$$;

-- Function to get concept graph for a module
CREATE OR REPLACE FUNCTION get_concept_graph(module_id_param UUID)
RETURNS TABLE (
    concept_id UUID,
    concept_title TEXT,
    concept_summary TEXT,
    concept_status TEXT,
    parent_id UUID,
    child_id UUID,
    relation TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RETURN QUERY
    SELECT 
        c.id as concept_id,
        c.title as concept_title,
        c.summary as concept_summary,
        c.status as concept_status,
        cl.parent_id,
        cl.child_id,
        cl.relation
    FROM concepts c
    LEFT JOIN concept_links cl ON (c.id = cl.parent_id OR c.id = cl.child_id)
    WHERE c.module_id = module_id_param
    AND c.user_id = auth.uid()
    ORDER BY c.created_at;
END;
$$;