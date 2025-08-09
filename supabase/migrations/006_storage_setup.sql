-- Create storage bucket for slides
INSERT INTO storage.buckets (id, name, public) VALUES ('slides', 'slides', true)
ON CONFLICT (id) DO NOTHING;

-- Create storage policies for slides bucket
CREATE POLICY "Users can upload their own slides" ON storage.objects 
    FOR INSERT WITH CHECK (bucket_id = 'slides' AND 
        (auth.uid()::text = (storage.foldername(name))[1] OR 
         (storage.foldername(name))[1] = '00000000-0000-0000-0000-000000000001'));

CREATE POLICY "Users can view their own slides" ON storage.objects 
    FOR SELECT USING (bucket_id = 'slides' AND 
        (auth.uid()::text = (storage.foldername(name))[1] OR 
         (storage.foldername(name))[1] = '00000000-0000-0000-0000-000000000001'));

CREATE POLICY "Users can update their own slides" ON storage.objects 
    FOR UPDATE USING (bucket_id = 'slides' AND 
        (auth.uid()::text = (storage.foldername(name))[1] OR 
         (storage.foldername(name))[1] = '00000000-0000-0000-0000-000000000001'));

CREATE POLICY "Users can delete their own slides" ON storage.objects 
    FOR DELETE USING (bucket_id = 'slides' AND 
        (auth.uid()::text = (storage.foldername(name))[1] OR 
         (storage.foldername(name))[1] = '00000000-0000-0000-0000-000000000001'));