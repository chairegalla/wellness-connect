import { BLOOD_GROUPS, type Profile } from '@wellness/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import {
  Controller,
  useForm,
  useWatch,
  type Control,
  type FieldPathByValue,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View, type TextInputProps } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { TextField } from '@/components/ui/TextField';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import {
  addAllergy,
  editSchema,
  toEditValues,
  toUpdate,
  type EditValues,
} from '@/features/profile/editing';
import { useActiveProfile, useUpdateProfile } from '@/features/profile/profileApi';
import { colors } from '@/lib/theme';

export default function EditProfileScreen() {
  const profile = useActiveProfile();
  return (
    <View style={styles.page}>
      <ProfileBanner />
      {profile.data ? (
        <EditForm key={profile.data.id} profile={profile.data} />
      ) : (
        <Screen>
          <QueryStatus query={profile} />
        </Screen>
      )}
    </View>
  );
}

function EditForm({ profile }: { profile: Profile }) {
  const { t } = useTranslation();
  const router = useRouter();
  const save = useUpdateProfile(profile.id);
  const { control, handleSubmit, formState, setValue } = useForm({
    resolver: zodResolver(editSchema),
    defaultValues: toEditValues(profile),
  });
  const [allergies, newAllergy] = useWatch({ control, name: ['allergies', 'newAllergy'] });

  const submit = handleSubmit((values) => {
    if (save.isPending) return;
    const update = toUpdate(profile, values);
    if (Object.keys(update).length === 0) router.back();
    else save.mutate(update, { onSuccess: () => router.back() });
  });
  const add = () => {
    setValue('allergies', addAllergy(allergies, newAllergy));
    setValue('newAllergy', '');
  };

  return (
    <Screen
      footer={
        <>
          {/* The field itself may have been scrolled out of sight. */}
          {formState.isSubmitted && !formState.isValid ? (
            <Notice tone="danger" text={t('details.checkAbove')} />
          ) : null}
          {save.error ? <Notice tone="danger" text={errorText(t, save.error)} /> : null}
          <Button
            label={t('editProfile.save')}
            onPress={() => void submit()}
            busy={save.isPending}
          />
        </>
      }
    >
      <FormField
        control={control}
        name="email"
        label={t('editProfile.email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        maxLength={254}
      />
      <FormField
        control={control}
        name="address"
        label={t('editProfile.address')}
        autoComplete="street-address"
        multiline
        maxLength={500}
      />
      <Controller
        control={control}
        name="bloodGroup"
        render={({ field }) => (
          <Segmented
            label={t('editProfile.bloodGroup')}
            columns={3}
            options={[
              ...BLOOD_GROUPS.map((group) => ({ value: group, label: group })),
              { value: 'unknown' as const, label: t('editProfile.unknown') },
            ]}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
      <View>
        <Text style={styles.heading}>{t('editProfile.allergies')}</Text>
        {allergies.length === 0 ? <Body muted>{t('editProfile.noAllergies')}</Body> : null}
        {allergies.map((name) => (
          <View key={name} style={styles.allergy}>
            <Text style={styles.allergyName}>{name}</Text>
            <Button
              variant="link"
              label={t('editProfile.removeAllergy', { name })}
              onPress={() =>
                setValue(
                  'allergies',
                  allergies.filter((other) => other !== name),
                )
              }
            />
          </View>
        ))}
      </View>
      <FormField
        control={control}
        name="newAllergy"
        label={t('editProfile.newAllergy')}
        placeholder={t('editProfile.newAllergyHint')}
        maxLength={100}
        onSubmitEditing={add}
        submitBehavior="submit"
      />
      <Button
        variant="secondary"
        label={t('editProfile.addAllergy')}
        onPress={add}
        disabled={!newAllergy.trim()}
      />
      <View>
        <Text style={styles.heading}>{t('editProfile.emergencyContact')}</Text>
        <Body muted>{t('editProfile.contactHelp')}</Body>
      </View>
      <FormField
        control={control}
        name="contactName"
        label={t('editProfile.contactName')}
        autoCapitalize="words"
        maxLength={100}
      />
      <FormField
        control={control}
        name="contactMobile"
        label={t('editProfile.contactMobile')}
        placeholder={t('editProfile.contactMobileHint')}
        keyboardType="phone-pad"
        maxLength={25}
      />
      <FormField
        control={control}
        name="contactRelationship"
        label={t('editProfile.contactRelationship')}
        placeholder={t('editProfile.contactRelationshipHint')}
        maxLength={100}
      />
    </Screen>
  );
}

type FormFieldProps = TextInputProps & {
  control: Control<EditValues>;
  name: FieldPathByValue<EditValues, string>;
  label: string;
};

function FormField({ control, name, ...input }: FormFieldProps) {
  const { t } = useTranslation();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <TextField
          {...input}
          value={field.value}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message && t(fieldState.error.message)}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  heading: { fontSize: 15, fontWeight: '600', color: colors.text },
  allergy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  allergyName: { flex: 1, fontSize: 16, color: colors.text },
});
