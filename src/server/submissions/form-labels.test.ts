import { describe, expect, it } from "vitest";
import { toSubmission } from "./fluent-forms";
import { formLabels, formOnPage, relabelFields } from "./form-labels";

// Cut down from the markup Fluent Forms renders on the live site.
const PAGE = `
<form class="search"><label for="s">Search</label><input id="s" name="s"></form>
<form data-form_id="4" id="fluentform_4"><fieldset>
  <input type="hidden" name="_wp_http_referer" value="/contact-us/" />
  <label for='ff_4_names_first_name_' id='label_ff_4_names_first_name_'>Full name</label>
  <input type="text" name="names[first_name]" id="ff_4_names_first_name_">
  <label for='ff_4_email'>Email</label><input type="email" name="email" id="ff_4_email" data-name="email">
  <label for='ff_4_input_text_1'>Company name</label><input type="text" name="input_text_1" id="ff_4_input_text_1">
  <label  >Main service required</label>
  <label class='ff-el-form-check-label' for='checkbox_1'><input  type="checkbox" name="checkbox[]" id='checkbox_1' value="SEO"> <span>SEO</span></label>
  <label class='ff-el-form-check-label' for='checkbox_2'><input  type="checkbox" name="checkbox[]" id='checkbox_2' value="Branding"> <span>Branding</span></label>
  <label for='ff_4_dropdown_1'>How did you find us&#63; <b>Tell &amp; win</b></label><select name="dropdown_1" id="ff_4_dropdown_1"></select>
  <textarea name="unlabelled" id="ff_4_unlabelled"></textarea>
</fieldset></form>
<form data-form_id="1"><label for='a'>First name</label><input name="names[first_name]" id="a">
  <label for='b'>Last name</label><input name="names[last_name]" id="b">
  <label for='c'>Priority</label><select name="dropdown_1" id="c"></select></form>`;

describe("formLabels", () => {
  it("reads each question of the form, checkboxes included", () => {
    expect(Object.fromEntries(formLabels(PAGE, "4"))).toEqual({
      names: "Full name",
      email: "Email",
      input_text_1: "Company name",
      checkbox: "Main service required",
      dropdown_1: "How did you find us? Tell & win",
    });
  });

  it("reads only the form asked for, and leaves a first and last name as one Name", () => {
    expect(Object.fromEntries(formLabels(PAGE, "1"))).toEqual({ dropdown_1: "Priority" });
    expect(formLabels(PAGE, "99").size).toBe(0);
  });
});

describe("relabelFields", () => {
  it("puts the answers under the questions, keeping order and unknown ones", () => {
    const body = { names: { first_name: "Ada" }, input_text_1: "Example Co", checkbox: ["SEO", "Branding"], dropdown_1: "ChatGPT", extra_field: "x" };
    const { fields } = toSubmission(body, { formName: null, siteUrl: "https://example.com" })!;
    expect(relabelFields(fields, body, formLabels(PAGE, "4"))).toEqual([
      { label: "Full name", value: "Ada" },
      { label: "Company name", value: "Example Co" },
      { label: "Main service required", value: "SEO, Branding" },
      { label: "How did you find us? Tell & win", value: "ChatGPT" },
      { label: "Extra field", value: "x" },
    ]);
  });
});

describe("formOnPage", () => {
  const SITE = "https://example.com";
  const body = { __submission: { form_id: 4 } };

  it("gives the form and its page without campaign parameters", () => {
    expect(formOnPage(body, "https://www.example.com/contact/?utm_source=x#form", SITE)).toEqual({
      formId: "4",
      pageUrl: "https://www.example.com/contact/",
    });
  });

  it("refuses pages that are not on the website, and entries without a form id", () => {
    for (const url of ["https://evil.test/", "https://example.com.evil.test/", "http://example.com/", "https://example.com:8443/", "nonsense", null]) {
      expect(formOnPage(body, url, SITE)).toBeNull();
    }
    expect(formOnPage({}, "https://example.com/", SITE)).toBeNull();
    expect(formOnPage({ __submission: { form_id: "4|x" } }, "https://example.com/", SITE)).toBeNull();
  });
});
